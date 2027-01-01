import fs from 'node:fs';
import path from 'node:path';

import { AuthenticationError } from '@anthropic-ai/sdk';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createFakeCommitter } from '../../commit/test-utils/createFakeCommitter.ts';
import type { Judge } from '../../model/types.ts';
import { createIngestStore, WRITING_CONFIG } from '../../test-utils/createIngestStore.ts';
import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import type { RunEffects } from '../run.ts';
import { createRunEffects } from '../test-utils/createRunEffects.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const CONFIG = 'start: 2026-12-01T00:00:00Z\nbudget: 10\nexclude-senders: ["@ads.example"]\n';

const FEED = renderFeed([
  buildFeedItem({ id: 'm1', group: 't1' }),
  buildFeedItem({ id: 'm2', group: 't2', sender: 'promo@ads.example' }),
  buildFeedItem({ source: 'chat', id: 'c1', group: 'r1' }),
]);

const CHAT_ENTRY = { cursor: 'c-0', watermark: { time: '2026-12-01T00:00:00Z', items: [] }, 'read-at': null };

describe('memex-ingest run', () => {
  it('prints per source the counts of its items and outcomes, and a summary of what it wrote', async () => {
    using tree = createStore();

    await expect(runFeed(tree, ['--feed', '-'], { readStdin: () => Promise.resolve(FEED) })).resolves.toStrictEqual({
      exitCode: 0,
      stderr:
        'memex-ingest run: committed 0000001 ingest/state.json\n' +
        'memex-ingest run: 2 judge calls; wrote ingest/state.json\n',
      stdout: 'chat\tcomplete\t1\t1\t0\t0\t1\t0\t0\t0\t\nmail\tcomplete\t2\t2\t1\t0\t1\t0\t0\t0\t\n',
    });
  });

  it('under --json, prints the report alone, reading the feed from a path', async () => {
    using tree = createStore({ files: { 'items.jsonl': FEED } });

    const result = await runFeed(tree, ['--feed', 'items.jsonl', '--json']);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('');
    expect(JSON.parse(result.stdout)).toStrictEqual({
      sources: [
        { id: 'chat', status: 'complete', read: 1, new: 1, excluded: 0, recorded: 0, judged: 1 },
        { id: 'mail', status: 'complete', read: 2, new: 2, excluded: 1, recorded: 0, judged: 1 },
      ],
      judgeCalls: 2,
      budgetExhausted: false,
      stateWritten: true,
      writes: [],
      proposals: [],
      rejections: [],
      commits: [{ hash: expect.any(String), paths: ['ingest/state.json'] }],
      restorations: [],
      judgeFailures: [],
      triageSkips: [],
      triageFailures: [],
      contextOmitted: 0,
      dryRun: false,
    });
  });

  it('with a triage in the config, asks its endpoint and skips a group scored below the threshold', async () => {
    const triage =
      "triage: { endpoint: 'http://127.0.0.1:8765/v1/systemone', model: openjev, threshold: 0.05, max-chars: 5000 }";
    using tree = createIngestStore({ config: `${WRITING_CONFIG}${triage}\n` });
    const endpoints: string[] = [];
    const judge = createRecordingJudge();

    const result = await runFeed(tree, ['--feed', '-'], {
      judge,
      readStdin: () => Promise.resolve(renderFeed([buildFeedItem({ id: 'm1', group: 't1' })])),
      createDecisionClient: (endpoint) => {
        endpoints.push(endpoint);
        return { ask: () => Promise.resolve({ ok: true, answers: { triage: { type: 'yes-no', probability: 0.01 } } }) };
      },
    });

    expect(result.exitCode).toBe(0);
    expect(endpoints).toStrictEqual(['http://127.0.0.1:8765/v1/systemone']);
    expect(judge.groups).toStrictEqual([]);
    expect(result.stderr).toContain('memex-ingest run: skipped mail/t1 at triage score 0.010, below 0.05\n');
    expect(result.stderr).toContain('memex-ingest run: the triage with openjev skipped 1 group\n');
  });

  it('without a triage in the config, never creates a decision client', async () => {
    using tree = createStore();

    const result = await runFeed(tree, ['--feed', '-'], {
      readStdin: () => Promise.resolve(FEED),
      createDecisionClient: () => {
        throw new Error('a decision client was created');
      },
    });

    expect(result.exitCode).toBe(0);
  });

  it('under --source, judges only that source and leaves the other entries as they were', async () => {
    using tree = createStore({ files: { 'items.jsonl': FEED }, sources: { chat: CHAT_ENTRY } });
    const judge = createRecordingJudge();

    const result = await runFeed(tree, ['--feed', 'items.jsonl', '--source', 'mail'], { judge });

    expect(result.exitCode).toBe(0);
    expect(judge.groups).toStrictEqual(['mail/t1']);
    expect(readState(tree)).toStrictEqual({
      version: 1,
      sources: { chat: CHAT_ENTRY, mail: expect.objectContaining({ 'read-at': '2026-12-02T12:00:00.000Z' }) },
    });
  });

  it('if a source cannot be read, runs the others, names it, and exits 1', async () => {
    const feed = FEED + renderFeed([{ source: 'chat', status: 'unreadable', error: 'token expired' }]);
    using tree = createStore({ files: { 'items.jsonl': feed }, sources: { chat: CHAT_ENTRY } });

    const result = await runFeed(tree, ['--feed', 'items.jsonl']);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('chat\tunreadable\t0\t0\t0\t0\t0\t0\t0\t0\ttoken expired\n');
    expect(result.stderr).toMatch(/memex-ingest run: could not read chat\n$/);
    expect(readState(tree)).toStrictEqual({
      version: 1,
      sources: { chat: CHAT_ENTRY, mail: expect.objectContaining({ 'read-at': '2026-12-02T12:00:00.000Z' }) },
    });
  });

  it("if another run holds the state's lock, exits 1 without judging", async () => {
    using tree = createStore({
      files: {
        'items.jsonl': FEED,
        'ingest/state.lock': JSON.stringify({ pid: 7, host: 'here', 'started-at': '2026-12-02T11:00:00Z' }),
      },
    });
    const judge = createRecordingJudge();

    const result = await runFeed(tree, ['--feed', 'items.jsonl'], { judge });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^memex-ingest run: .*state\.lock/);
    expect(judge.groups).toStrictEqual([]);
  });

  it('with an empty feed, reads nothing and exits 0', async () => {
    using tree = createStore();

    const result = await runFeed(tree, ['--feed', '-']);

    expect(result).toMatchObject({ exitCode: 0, stdout: '' });
  });

  it('if the feed has an invalid line, names it and exits 1', async () => {
    using tree = createStore({ files: { 'items.jsonl': `${FEED}{"source": "mail"}\n` } });

    const result = await runFeed(tree, ['--feed', 'items.jsonl']);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^memex-ingest run: items\.jsonl: feed line 4 is invalid/);
    expect(fs.existsSync(path.join(tree.dir, 'ingest/state.json'))).toBe(false);
  });

  it('if the feed file exists but cannot be read, exits 1', async () => {
    using tree = createStore({ files: { 'items.jsonl': FEED } });
    const denied = Object.assign(new Error('permission denied'), { code: 'EACCES' });

    const result = await runFeed(tree, ['--feed', 'items.jsonl'], { readFile: () => Promise.reject(denied) });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^memex-ingest run: items\.jsonl: cannot be read: .*permission denied/);
  });

  it("creates the judge for the config's model before it reads the feed", async () => {
    using tree = createStore({
      config: `${CONFIG}judge: { model: claude-sonnet-5-5 }\n`,
      files: { 'items.jsonl': FEED },
    });
    const events: string[] = [];
    const effects = createRunEffects(tree.dir, {
      createJudge: (model) => {
        events.push(`judge ${model}`);
        return createRecordingJudge();
      },
      readFile: (file) => {
        events.push('feed');
        return fs.promises.readFile(file, 'utf8');
      },
    });

    const result = await runWithBuffers(['run', '--feed', 'items.jsonl'], effects);

    expect(result.exitCode).toBe(0);
    expect(events).toStrictEqual(['judge claude-sonnet-5-5', 'feed']);
  });

  it('with an invalid judge config, exits 1 naming it, and writes neither the state nor the lock', async () => {
    using tree = createStore({ config: `${CONFIG}judge: { model: "" }\n` });
    const effects = createRunEffects(tree.dir, { readStdin: () => Promise.reject(new Error('stdin was read')) });

    const result = await runWithBuffers(['run', '--feed', '-'], effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/config\.yaml is invalid:\n {2}\/judge\/model/);
    expect(fs.readdirSync(path.join(tree.dir, 'ingest'))).toStrictEqual(['config.yaml']);
  });

  it("when the model's API rejects the credential, exits 1 with the API's message", async () => {
    using tree = createStore({ files: { 'items.jsonl': FEED } });
    const rejected = new AuthenticationError(
      401,
      { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } },
      undefined,
      new Headers(),
    );

    const result = await runFeed(tree, ['--feed', 'items.jsonl'], { judge: { judge: () => Promise.reject(rejected) } });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^memex-ingest run: .*invalid x-api-key/);
  });

  it("names each record written, proposal, rejected action with memex's findings, and commit", async () => {
    using tree = createIngestStore({
      files: { 'items.jsonl': renderFeed([buildFeedItem({ sender: 'bo@example.com' })]) },
    });

    const result = await runFeed(tree, ['--feed', 'items.jsonl'], { judge: createWritingJudge() });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('mail\tcomplete\t1\t1\t0\t0\t1\t2\t1\t1\t\n');
    const lines = result.stderr.split('\n');
    expect(lines[0]).toMatch(
      /^memex-ingest run: created document\/email records\/evidence\/\S+\.md \(evidence of m1\)$/,
    );
    expect(lines[1]).toMatch(/^memex-ingest run: created task\/payment records\/task\/pay-the-invoice--\S+\.md$/);
    expect(lines.slice(2, 4)).toStrictEqual([
      'memex-ingest run: proposed for mail/t1: no entity has the contact bo@example.com',
      'memex-ingest run: rejected create for mail/t1: memex refused the record',
    ]);
    expect(lines[4]).toMatch(/^memex-ingest run: {3}status: /);
    expect(lines[5]).toBe('memex-ingest run: committed 0000001 mail/t1');
    expect(lines.at(-2)).toBe('memex-ingest run: 1 judge call; wrote ingest/state.json');
  });

  it('if the state file has uncommitted changes, names it and exits 1 without judging', async () => {
    using tree = createStore({ files: { 'items.jsonl': FEED } });
    const judge = createRecordingJudge();

    const result = await runFeed(tree, ['--feed', 'items.jsonl'], {
      judge,
      committer: createFakeCommitter({ changed: ['ingest/state.json'] }),
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe(
      'memex-ingest run: ingest/state.json has uncommitted changes; commit or discard them before a run\n',
    );
    expect(judge.groups).toStrictEqual([]);
  });

  it('under --dry-run, reports the writes and leaves the store and its state unchanged', async () => {
    using tree = createIngestStore({ files: { 'items.jsonl': renderFeed([buildFeedItem()]) } });

    const result = await runFeed(tree, ['--feed', 'items.jsonl', '--dry-run', '--json'], {
      judge: createWritingJudge(),
    });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ dryRun: true, stateWritten: false, writes: [{}, {}] });
    expect(tree.list('')).toStrictEqual(['ingest', 'items.jsonl', 'store.yaml']);
    expect(tree.list('ingest')).toStrictEqual(['config.yaml']);
  });

  it.each([
    {
      name: 'without --feed in a store that does not configure a Gmail source',
      args: [],
      message: /--feed is required when ingest\/config\.yaml does not configure a Gmail source/,
    },
    { name: 'for a feed path that does not exist', args: ['--feed', 'absent.jsonl'], message: /file not found/ },
    {
      name: 'for a source that the feed does not name',
      args: ['--feed', 'items.jsonl', '--source', 'sms'],
      message:
        /--source sms: neither the feed nor ingest\/config\.yaml has a source with this id; the sources are chat, mail/,
    },
  ])('$name, exits 2', async ({ args, message }) => {
    using tree = createStore({ files: { 'items.jsonl': FEED } });

    const result = await runFeed(tree, args);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toMatch(message);
  });
});

// region | Helpers

/** Returns a judge that records each group as `source/id` and returns no actions. */
function createRecordingJudge(): Judge & { groups: string[] } {
  const groups: string[] = [];
  return {
    groups,
    judge: ({ group }) => {
      groups.push(`${group.source}/${group.id}`);
      return Promise.resolve([]);
    },
  };
}

/**
 * Creates a temporary store with an ingestion config, by default `CONFIG`, extra files, and, when given, a state of
 * these entries.
 */
function createStore(
  options: {
    readonly config?: string;
    readonly files?: Record<string, string>;
    readonly sources?: Record<string, unknown>;
  } = {},
): TempTree {
  const { config = CONFIG, files = {}, sources } = options;
  return createTempTree({
    'store.yaml': '',
    'ingest/config.yaml': config,
    ...(sources !== undefined && { 'ingest/state.json': `${JSON.stringify({ version: 1, sources })}\n` }),
    ...files,
  });
}

/** Returns a judge that creates a payment task resting on each group's first item, and one that memex refuses. */
function createWritingJudge(): Judge {
  const payment = { 'record-type': 'task', kind: 'payment', title: 'Pay the invoice', status: 'open' };
  return {
    judge: ({ group }) => {
      const items = [group.items[0]?.id ?? ''];
      return Promise.resolve([
        { action: 'create', items, fields: payment },
        { action: 'create', items, fields: { ...payment, title: 'Late', status: 'late' } },
      ]);
    },
  };
}

/** Reads and parses the state file of a temporary store. */
function readState(tree: TempTree): unknown {
  return JSON.parse(fs.readFileSync(path.join(tree.dir, 'ingest/state.json'), 'utf8'));
}

/**
 * Runs `memex-ingest run` in the root of a temporary store with the given judge, by default a recording one, and the
 * given effects.
 */
async function runFeed(
  tree: TempTree,
  args: readonly string[],
  overrides: Partial<RunEffects> & { readonly judge?: Judge } = {},
): Promise<BufferedRun> {
  const { judge = createRecordingJudge(), ...effects } = overrides;
  return runWithBuffers(['run', ...args], createRunEffects(tree.dir, { createJudge: () => judge, ...effects }));
}

// endregion | Helpers
