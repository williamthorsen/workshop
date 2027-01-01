import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import type { CalibrationExample } from '../../calibration/types.ts';
import { createFakeCommitter } from '../../commit/test-utils/createFakeCommitter.ts';
import { createFeedSources } from '../../feed/createFeedSources.ts';
import { JudgeOutputError } from '../../judge/JudgeOutputError.ts';
import type { Action, Judge, Triage } from '../../model/types.ts';
import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import { type IngestEffects, runIngest } from '../runIngest.ts';

const NOW = new Date('2026-12-02T12:00:00Z');
const FEED = renderFeed([
  buildFeedItem({ id: 'm1', group: 't1', time: '2026-12-02T08:00:00Z' }),
  buildFeedItem({ id: 'm2', group: 't2', time: '2026-12-02T09:00:00Z' }),
  buildFeedItem({ id: 'm3', group: 't2', time: '2026-12-02T10:00:00Z' }),
  buildFeedItem({ id: 'm4', group: 't3', time: '2026-12-02T11:00:00Z' }),
]);

describe('runIngest with examples', () => {
  it('records each judged group without triaging it, labelled by whether the judge returned an action', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': 'start: 2026-12-01T00:00:00Z\nbudget: 5\n' });
    const examples: CalibrationExample[] = [];
    const triage = createCountingTriage();
    const judge = createScriptedJudge({
      t1: [],
      t2: [{ action: 'propose', items: ['m3'], summary: 'A task' }],
      t3: 'invalid',
    });

    const report = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(FEED),
      judge,
      effects: EFFECTS,
      triage: { triage, model: 'openjev', threshold: 0.99 },
      examples: { maxChars: 100, record: (example) => Promise.resolve(void examples.push(example)) },
    });

    expect(triage.calls).toBe(0);
    expect(report).not.toHaveProperty('triage');
    expect(report).toMatchObject({ judgeCalls: 3, triageSkips: [] });
    expect(examples.map(({ id, label }) => ({ id, label }))).toStrictEqual([
      { id: 'mail/t1/m1', label: false },
      { id: 'mail/t2/m3', label: true },
    ]);
    expect(examples[1]?.state).toContain('"id": "m2"');
  });

  it('records no example for a group past the budget', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': 'start: 2026-12-01T00:00:00Z\nbudget: 1\n' });
    const examples: CalibrationExample[] = [];

    const report = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(FEED),
      judge: createScriptedJudge({ t1: [] }),
      effects: EFFECTS,
      examples: { maxChars: 100, record: (example) => Promise.resolve(void examples.push(example)) },
    });

    expect(report.budgetExhausted).toBe(true);
    expect(examples.map((example) => example.id)).toStrictEqual(['mail/t1/m1']);
  });

  it("judges past the config's budget up to the option's budget", async () => {
    using tree = createTempTree({ 'ingest/config.yaml': 'start: 2026-12-01T00:00:00Z\nbudget: 1\n' });

    const report = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(FEED),
      judge: createScriptedJudge({ t1: [], t2: [], t3: [] }),
      effects: EFFECTS,
      budget: 2,
    });

    expect(report).toMatchObject({ judgeCalls: 2, budgetExhausted: true });
  });

  it('ends the run with the error that recording an example throws', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': 'start: 2026-12-01T00:00:00Z\nbudget: 5\n' });

    const run = runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(FEED),
      judge: createScriptedJudge({ t1: [] }),
      effects: EFFECTS,
      examples: { maxChars: 100, record: () => Promise.reject(new Error('disk full')) },
    });

    await expect(run).rejects.toThrow('disk full');
  });
});

// region | Helpers

const EFFECTS: Partial<IngestEffects> = {
  pid: 1,
  host: 'here',
  now: () => NOW,
  isProcessRunning: () => true,
  committer: createFakeCommitter(),
};

/** Returns a triage that counts its calls and scores every group 0. */
function createCountingTriage(): Triage & { readonly calls: number } {
  let calls = 0;
  return {
    get calls() {
      return calls;
    },
    triage: () => {
      calls += 1;
      return Promise.resolve({ ok: true, score: 0 });
    },
  };
}

/** Returns a judge that returns each group's scripted actions, or throws `JudgeOutputError` for `invalid`. */
function createScriptedJudge(script: Readonly<Record<string, readonly Action[] | 'invalid'>>): Judge {
  return {
    judge: ({ group }) => {
      const actions = script[group.id];
      if (actions === undefined) throw new Error(`no actions for ${group.id}`);
      if (actions === 'invalid') throw new JudgeOutputError('not a list of actions');
      return Promise.resolve(actions);
    },
  };
}

// endregion | Helpers
