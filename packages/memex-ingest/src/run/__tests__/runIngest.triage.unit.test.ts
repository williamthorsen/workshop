import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createFakeCommitter } from '../../commit/test-utils/createFakeCommitter.ts';
import { createFeedSources } from '../../feed/createFeedSources.ts';
import type { Judge, Triage, TriageVerdict } from '../../model/types.ts';
import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import { type IngestEffects, runIngest } from '../runIngest.ts';

const NOW = new Date('2026-12-02T12:00:00Z');
const CONFIG = 'start: 2026-12-01T00:00:00Z\nbudget: 1\n';
const FEED = renderFeed([
  buildFeedItem({ id: 'm1', group: 't1', time: '2026-12-02T08:00:00Z' }),
  buildFeedItem({ id: 'm2', group: 't2', time: '2026-12-02T09:00:00Z' }),
]);

describe('runIngest with a triage', () => {
  it('settles a group scored below the threshold without judging it or counting it against the budget', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': CONFIG });
    const judge = createRecordingJudge();
    const triage = createFakeTriage({ t1: { ok: true, score: 0.01 }, t2: { ok: true, score: 0.9 } });
    const options = {
      storeDir: tree.dir,
      judge,
      effects: EFFECTS,
      triage: { triage, model: 'openjev', threshold: 0.05 },
    };

    const report = await runIngest({ ...options, sources: createFeedSources(FEED) });

    expect(judge.groups).toStrictEqual(['t2']);
    expect(report).toMatchObject({
      sources: [{ id: 'mail', status: 'complete', new: 2, judged: 1 }],
      judgeCalls: 1,
      budgetExhausted: false,
      triage: { model: 'openjev', threshold: 0.05 },
      triageSkips: [{ source: 'mail', group: 't1', items: ['m1'], score: 0.01 }],
      triageFailures: [],
    });

    const second = await runIngest({ ...options, sources: createFeedSources(FEED) });

    expect(triage.groups).toStrictEqual(['t1', 't2']);
    expect(second).toMatchObject({ sources: [{ new: 0 }], judgeCalls: 0, triageSkips: [] });
  });

  it('judges a group whose score equals the threshold', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': CONFIG });
    const judge = createRecordingJudge();
    const triage = createFakeTriage({ t1: { ok: true, score: 0.05 } });

    const report = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(FEED),
      judge,
      effects: EFFECTS,
      triage: { triage, model: 'openjev', threshold: 0.05 },
    });

    expect(judge.groups).toStrictEqual(['t1']);
    expect(report).toMatchObject({ judgeCalls: 1, budgetExhausted: true, triageSkips: [] });
  });

  it('judges a group that the triage could not score, and reports the failure', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': CONFIG });
    const judge = createRecordingJudge();
    const triage = createFakeTriage({ t1: { ok: false, kind: 'unreachable', message: 'connection refused' } });

    const report = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(FEED),
      judge,
      effects: EFFECTS,
      triage: { triage, model: 'openjev', threshold: 0.05 },
    });

    expect(judge.groups).toStrictEqual(['t1']);
    expect(report).toMatchObject({
      judgeCalls: 1,
      triageFailures: [
        { source: 'mail', group: 't1', items: ['m1'], kind: 'unreachable', message: 'connection refused' },
      ],
    });
  });

  it('reports empty triage outcomes and omits the triage settings for a run without a triage', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': CONFIG });

    const report = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(FEED),
      judge: createRecordingJudge(),
      effects: EFFECTS,
    });

    expect(report).not.toHaveProperty('triage');
    expect(report).toMatchObject({ triageSkips: [], triageFailures: [], budgetExhausted: true });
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

/** Returns a judge that records the id of each group that it judges and returns no actions. */
function createRecordingJudge(): Judge & { readonly groups: string[] } {
  const groups: string[] = [];
  return {
    groups,
    judge: ({ group }) => {
      groups.push(group.id);
      return Promise.resolve([]);
    },
  };
}

/** Returns a triage that records the id of each group that it scores and returns its verdict by group id. */
function createFakeTriage(verdicts: Readonly<Record<string, TriageVerdict>>): Triage & { readonly groups: string[] } {
  const groups: string[] = [];
  return {
    groups,
    triage: ({ group }) => {
      groups.push(group.id);
      const verdict = verdicts[group.id];
      if (verdict === undefined) throw new Error(`no verdict for ${group.id}`);
      return Promise.resolve(verdict);
    },
  };
}

// endregion | Helpers
