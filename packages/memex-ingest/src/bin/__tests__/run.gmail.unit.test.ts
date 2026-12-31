import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { writeGmailCredential } from '../../gmail/gmailCredential.ts';
import { createFakeGmail, type FakeGmail } from '../../gmail/test-utils/createFakeGmail.ts';
import type { Judge } from '../../model/types.ts';
import { GOOGLE_TOKEN_URL } from '../../oauth/googleOAuth.ts';
import {
  createFakeGoogleToken,
  FAKE_CLIENT,
  FAKE_REFRESH_TOKEN,
  type FakeGoogleToken,
} from '../../oauth/test-utils/createFakeGoogleToken.ts';
import { createMemorySecretStore } from '../../test-utils/createMemorySecretStore.ts';
import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import type { RunEffects } from '../run.ts';
import { createRunEffects } from '../test-utils/createRunEffects.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const ACCOUNT = 'me@example.com';

const CONFIG = [
  'start: 2026-12-01T00:00:00Z',
  'budget: 10',
  'sources:',
  '  mail:',
  '    type: gmail',
  `    account: ${ACCOUNT}`,
  '',
].join('\n');

const CHAT_FEED = renderFeed([buildFeedItem({ source: 'chat', id: 'c1', group: 'r1' })]);

describe('memex-ingest run over a configured Gmail source', () => {
  it('without --feed, reads the mailbox with the credential that auth gmail stored', async () => {
    using tree = createStore();
    const google = createGoogle();
    google.gmail.addMessage({ id: 'm1', threadId: 't1', time: '2026-12-02T09:00:00Z' });
    google.gmail.addMessage({ id: 'm2', threadId: 't2', time: '2026-12-02T10:00:00Z' });
    const judge = createRecordingJudge();

    const result = await runIn(tree, [], { ...google.effects, judge });

    expect(result).toMatchObject({ exitCode: 0, stdout: 'mail\tcomplete\t2\t2\t0\t0\t2\t0\t0\t0\t\n' });
    expect(judge.groups).toStrictEqual(['mail/t1', 'mail/t2']);
    expect(google.token.requests).toHaveLength(1);
  });

  it('with --feed, reads the feed sources too, in order of their ids', async () => {
    using tree = createStore({ files: { 'items.jsonl': CHAT_FEED } });
    const google = createGoogle();
    google.gmail.addMessage({ id: 'm1', threadId: 't1', time: '2026-12-02T09:00:00Z' });
    const judge = createRecordingJudge();

    const result = await runIn(tree, ['--feed', 'items.jsonl'], { ...google.effects, judge });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('chat\tcomplete\t1\t1\t0\t0\t1\t0\t0\t0\t\nmail\tcomplete\t1\t1\t0\t0\t1\t0\t0\t0\t\n');
  });

  it('when the credential is missing, names auth gmail, still runs the feed source, and exits 1', async () => {
    using tree = createStore({ files: { 'items.jsonl': CHAT_FEED } });
    const google = createGoogle({ seeded: false });

    const result = await runIn(tree, ['--feed', 'items.jsonl', '--json'], google.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe('memex-ingest run: could not read mail\n');
    expect(JSON.parse(result.stdout)).toMatchObject({
      sources: [
        { id: 'chat', status: 'complete', judged: 1 },
        { id: 'mail', status: 'unreadable', error: expect.stringContaining(`memex-ingest auth gmail ${ACCOUNT}`) },
      ],
    });
    expect(google.token.requests).toHaveLength(0);
  });

  it('when Google is unreachable, reports the error without the auth gmail advice', async () => {
    using tree = createStore();
    const google = createGoogle();
    const effects = { ...google.effects, fetch: () => Promise.reject(new TypeError('fetch failed')) };

    const result = await runIn(tree, ['--json'], effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain("Google's token endpoint cannot be reached");
    expect(result.stdout).not.toContain('auth gmail');
  });

  it('with --source naming a feed source, reaches neither the keychain nor Google', async () => {
    using tree = createStore({ files: { 'items.jsonl': CHAT_FEED } });

    const result = await runIn(tree, ['--feed', 'items.jsonl', '--source', 'chat'], {
      createStore: () => {
        throw new Error('the run opened the keychain');
      },
      fetch: () => {
        throw new Error('the run reached Google');
      },
    });

    expect(result).toMatchObject({ exitCode: 0, stdout: 'chat\tcomplete\t1\t1\t0\t0\t1\t0\t0\t0\t\n' });
  });

  it('with --source naming the Gmail source, still validates the feed', async () => {
    using tree = createStore({ files: { 'items.jsonl': '{"source": "chat"}\n' } });
    const google = createGoogle();

    const result = await runIn(tree, ['--feed', 'items.jsonl', '--source', 'mail'], google.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^memex-ingest run: items\.jsonl: /);
    expect(google.token.requests).toHaveLength(0);
  });

  it.each([
    {
      name: 'for a feed that names the Gmail source',
      args: ['--feed', 'items.jsonl'],
      feed: renderFeed([buildFeedItem({ source: 'mail' })]),
      message: /items\.jsonl: the feed names mail, which ingest\/config\.yaml configures as a Gmail source/,
    },
    {
      name: 'for a --source that neither set has',
      args: ['--feed', 'items.jsonl', '--source', 'sms'],
      feed: CHAT_FEED,
      message:
        /--source sms: neither the feed nor ingest\/config\.yaml has a source with this id; the sources are chat, mail/,
    },
  ])('$name, exits 2 without reaching Google', async ({ args, feed, message }) => {
    using tree = createStore({ files: { 'items.jsonl': feed } });
    const google = createGoogle();

    const result = await runIn(tree, args, google.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toMatch(message);
    expect(google.token.requests).toHaveLength(0);
  });

  it("passes the run-memex-ingest skill's config check without a judge call, the keychain, or Google", async () => {
    using tree = createStore({ files: { 'check.jsonl': '{"source":"config-check","status":"complete"}\n' } });

    const result = await runIn(tree, ['--feed', 'check.jsonl', '--source', 'config-check', '--dry-run', '--json'], {
      createStore: () => {
        throw new Error('the check opened the keychain');
      },
      fetch: () => {
        throw new Error('the check reached Google');
      },
      judge: {
        judge: () => {
          throw new Error('the check called the judge');
        },
      },
    });

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ judgeCalls: 0, dryRun: true });
  });

  it('does not count an id that has only a start override as a source', async () => {
    using tree = createStore({ config: `${CONFIG}  feed-only:\n    start: 2026-11-01T00:00:00Z\n` });

    const result = await runIn(tree, ['--source', 'feed-only'], createGoogle().effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toMatch(/the sources are mail$/m);
  });
});

// region | Helpers

/** A fake Google, a mailbox, and the effects of a run that reach them. */
interface FakeGoogle {
  readonly effects: Partial<RunEffects>;
  readonly gmail: FakeGmail;
  readonly token: FakeGoogleToken;
}

/**
 * Creates a fake token endpoint and mailbox for `ACCOUNT` and effects that route each request to one of them, with a
 * keychain that holds the account's credential unless `seeded` is false.
 */
function createGoogle({ seeded = true } = {}): FakeGoogle {
  const gmail = createFakeGmail();
  const token = createFakeGoogleToken({ accessToken: 'fake-token' });
  const store = createMemorySecretStore();
  if (seeded) writeGmailCredential(store, ACCOUNT, { ...FAKE_CLIENT, refreshToken: FAKE_REFRESH_TOKEN });
  return {
    gmail,
    token,
    effects: {
      createStore: () => store,
      fetch: (url, init) =>
        url === GOOGLE_TOKEN_URL
          ? token.fetch(url, { method: 'POST', headers: init.headers, body: init.body ?? '' })
          : gmail.fetch(url, init),
    },
  };
}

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

/** Creates a temporary store with an ingestion config, by default `CONFIG`, and extra files. */
function createStore(options: { readonly config?: string; readonly files?: Record<string, string> } = {}): TempTree {
  const { config = CONFIG, files = {} } = options;
  return createTempTree({ 'store.yaml': '', 'ingest/config.yaml': config, ...files });
}

/** Runs `memex-ingest run` in the root of a temporary store with the given judge and effects. */
async function runIn(
  tree: TempTree,
  args: readonly string[],
  overrides: Partial<RunEffects> & { readonly judge?: Judge } = {},
): Promise<BufferedRun> {
  const { judge = createRecordingJudge(), ...effects } = overrides;
  return runWithBuffers(['run', ...args], createRunEffects(tree.dir, { createJudge: () => judge, ...effects }));
}

// endregion | Helpers
