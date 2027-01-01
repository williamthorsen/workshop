import fs from 'node:fs';
import path from 'node:path';

import type { TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { parseExamplesText } from '../../calibration/examples-file.ts';
import type { CalibrationExample } from '../../calibration/types.ts';
import type { Action, Judge } from '../../model/types.ts';
import { createIngestStore, WRITING_CONFIG } from '../../test-utils/createIngestStore.ts';
import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import type { RunEffects } from '../run.ts';
import { createRunEffects } from '../test-utils/createRunEffects.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const TRIAGE =
  "triage: { endpoint: 'http://127.0.0.1:8765/v1/systemone', model: openjev, threshold: 0.9, max-chars: 50 }";
const CONFIG = `${WRITING_CONFIG}${TRIAGE}\n`;
const FEED = renderFeed([
  buildFeedItem({ id: 'm1', group: 't1', time: '2026-12-02T08:00:00Z' }),
  buildFeedItem({ id: 'm2', group: 't2', time: '2026-12-02T09:00:00Z' }),
]);
const PROPOSAL: Action = { action: 'propose', items: ['m2'], summary: 'A task' };

describe('memex-ingest run --examples', () => {
  it("writes each judged group's example without triaging, and reports the count", async () => {
    using tree = createStore();

    const result = await runFeed(tree, ['--examples', 'examples.jsonl'], {
      createDecisionClient: () => {
        throw new Error('a decision client was created');
      },
    });

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toContain('memex-ingest run: wrote 2 examples to examples.jsonl\n');
    expect(readExamples(tree).map(({ id, label }) => ({ id, label }))).toStrictEqual([
      { id: 'mail/t1/m1', label: false },
      { id: 'mail/t2/m2', label: true },
    ]);
    expect(readExamples(tree)[0]?.state).toMatch(/^Writable kinds of the store:\n/);
  });

  it('replaces the examples whose ids it records again, keeps the others, and reports them under --json', async () => {
    const kept = { id: 'mail/t0/m0', state: 'kept', label: true };
    const stale = { id: 'mail/t1/m1', state: 'stale', label: true };
    using tree = createStore({ 'examples.jsonl': `${JSON.stringify(kept)}\n${JSON.stringify(stale)}\n` });

    const result = await runFeed(tree, ['--examples', 'examples.jsonl', '--dry-run', '--json']);

    expect(JSON.parse(result.stdout)).toMatchObject({ examples: { path: 'examples.jsonl', written: 2 } });
    expect(readExamples(tree).map(({ id, label }) => ({ id, label }))).toStrictEqual([
      { id: 'mail/t0/m0', label: true },
      { id: 'mail/t1/m1', label: false },
      { id: 'mail/t2/m2', label: true },
    ]);
  });

  it('writes the file and reports zero examples when it judges nothing', async () => {
    using tree = createStore();

    const result = await runFeed(tree, ['--examples', 'examples.jsonl'], { readStdin: () => Promise.resolve('') });

    expect(result.stderr).toContain('memex-ingest run: wrote 0 examples to examples.jsonl\n');
    expect(fs.readFileSync(path.join(tree.dir, 'examples.jsonl'), 'utf8')).toBe('');
  });

  it('exits 2 in a store whose config does not declare triage', async () => {
    using tree = createStore({ 'ingest/config.yaml': WRITING_CONFIG });

    const result = await runFeed(tree, ['--examples', 'examples.jsonl']);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('--examples examples.jsonl: ingest/config.yaml must declare triage');
  });

  it('exits 1 before it judges anything when the existing file is invalid', async () => {
    using tree = createStore({ 'examples.jsonl': '{"id": 1}\n' });
    const judge = createScriptedJudge();

    const result = await runFeed(tree, ['--examples', 'examples.jsonl'], { createJudge: () => judge });

    expect(result).toMatchObject({
      exitCode: 1,
      stderr: 'memex-ingest run: examples.jsonl: line 1 is not an object with a string id\n',
    });
    expect(judge.calls).toBe(0);
  });

  it('exits 1 before it judges anything when the file cannot be written', async () => {
    using tree = createStore();
    const judge = createScriptedJudge();

    const result = await runFeed(tree, ['--examples', 'missing/examples.jsonl'], { createJudge: () => judge });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^memex-ingest run: missing\/examples\.jsonl: cannot be written: /);
    expect(judge.calls).toBe(0);
  });

  it('exits 1 and keeps the examples already written when a later write fails', async () => {
    using tree = createStore();
    let writes = 0;
    const writeFile: RunEffects['writeFile'] = (file, text) => {
      writes += 1;
      if (writes === 3) return Promise.reject(new Error('disk full'));
      fs.writeFileSync(file, text);
      return Promise.resolve();
    };

    const result = await runFeed(tree, ['--examples', 'examples.jsonl'], { writeFile });

    expect(result).toMatchObject({
      exitCode: 1,
      stderr: 'memex-ingest run: examples.jsonl: cannot be written: disk full\n',
    });
    expect(readExamples(tree).map((example) => example.id)).toStrictEqual(['mail/t1/m1']);
  });
});

describe('memex-ingest run --examples --verdicts', () => {
  it('labels each group by its recorded verdict without creating a judge', async () => {
    const verdicts = [
      { group: 't1', actions: [] },
      { group: 't2', contextIds: [], actions: [PROPOSAL], ms: 900 },
    ];
    using tree = createStore({ 'verdicts.jsonl': verdicts.map((line) => `${JSON.stringify(line)}\n`).join('') });

    const result = await runFeed(tree, ['--examples', 'examples.jsonl', '--verdicts', 'verdicts.jsonl', '--dry-run'], {
      createJudge: () => {
        throw new Error('a judge was created');
      },
    });

    expect(result.exitCode).toBe(0);
    expect(readExamples(tree).map(({ id, label }) => ({ id, label }))).toStrictEqual([
      { id: 'mail/t1/m1', label: false },
      { id: 'mail/t2/m2', label: true },
    ]);
  });

  it("replays every recorded group, whatever the config's budget", async () => {
    const verdicts = [
      { group: 't1', actions: [] },
      { group: 't2', actions: [PROPOSAL] },
    ];
    using tree = createStore({
      'ingest/config.yaml': CONFIG.replace('budget: 10', 'budget: 1'),
      'verdicts.jsonl': verdicts.map((line) => `${JSON.stringify(line)}\n`).join(''),
    });

    const result = await runFeed(tree, ['--examples', 'examples.jsonl', '--verdicts', 'verdicts.jsonl', '--dry-run']);

    expect(result.exitCode).toBe(0);
    expect(readExamples(tree).map((example) => example.id)).toStrictEqual(['mail/t1/m1', 'mail/t2/m2']);
  });

  it.each([
    ['without --dry-run', ['--examples', 'examples.jsonl']],
    ['without --examples', ['--dry-run']],
  ])('exits 2 %s', async (_case, flags) => {
    using tree = createStore({ 'verdicts.jsonl': '' });

    const result = await runFeed(tree, ['--verdicts', 'verdicts.jsonl', ...flags]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('--verdicts verdicts.jsonl: requires --examples and --dry-run');
  });

  it('exits 1 for a group without a recorded verdict, keeping the examples before it', async () => {
    using tree = createStore({ 'verdicts.jsonl': `${JSON.stringify({ group: 't1', actions: [] })}\n` });

    const result = await runFeed(tree, ['--examples', 'examples.jsonl', '--verdicts', 'verdicts.jsonl', '--dry-run']);

    expect(result).toMatchObject({ exitCode: 1, stderr: 'memex-ingest run: no recorded verdict for mail/t2\n' });
    expect(readExamples(tree).map((example) => example.id)).toStrictEqual(['mail/t1/m1']);
  });

  it('exits 1 for a verdicts file that is invalid', async () => {
    using tree = createStore({ 'verdicts.jsonl': '{"group": "t1"}\n' });

    const result = await runFeed(tree, ['--examples', 'examples.jsonl', '--verdicts', 'verdicts.jsonl', '--dry-run']);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^memex-ingest run: verdicts\.jsonl: line 1 is invalid: /);
  });
});

// region | Helpers

/** Returns a judge that counts its calls and proposes a task for group `t2` alone. */
function createScriptedJudge(): Judge & { readonly calls: number } {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    judge: ({ group }) => {
      calls += 1;
      return Promise.resolve(group.id === 't2' ? [PROPOSAL] : []);
    },
  };
}

/** Creates a temporary writing store whose config declares a triage, with the given files added or replaced. */
function createStore(files: Record<string, string> = {}): TempTree {
  return createIngestStore({ config: CONFIG, files });
}

/** Reads the examples file of the store. */
function readExamples(tree: TempTree): CalibrationExample[] {
  const text = fs.readFileSync(path.join(tree.dir, 'examples.jsonl'), 'utf8');
  return parseExamplesText(text).values().toArray();
}

/** Runs `memex-ingest run --feed -` over `FEED` in the store, with a scripted judge and the given effects. */
async function runFeed(
  tree: TempTree,
  args: readonly string[],
  overrides: Partial<RunEffects> = {},
): Promise<BufferedRun> {
  const effects = createRunEffects(tree.dir, {
    createJudge: () => createScriptedJudge(),
    readStdin: () => Promise.resolve(FEED),
    ...overrides,
  });
  return runWithBuffers(['run', '--feed', '-', ...args], effects);
}

// endregion | Helpers
