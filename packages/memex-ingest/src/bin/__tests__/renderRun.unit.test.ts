import { describe, expect, it } from 'vitest';

import type { IngestReport } from '../../run/runIngest.ts';
import { renderRun } from '../renderRun.ts';

const REPORT: IngestReport = {
  sources: [{ id: 'mail', status: 'complete', read: 1, new: 1, excluded: 0, recorded: 0, judged: 1 }],
  judgeCalls: 1,
  budgetExhausted: false,
  stateWritten: true,
  writes: [],
  proposals: [],
  rejections: [],
  commits: [{ hash: 'abcdef0123456789', paths: ['ingest/state.json'] }],
  restorations: [{ source: 'mail', group: 't1', items: ['m1'], findings: ['records/task/pay--01.md: an error'] }],
  judgeFailures: [{ source: 'mail', group: 't2', items: ['m2'], reason: 'the reply is not JSON' }],
  triageSkips: [],
  triageFailures: [],
  contextOmitted: 0,
  dryRun: false,
};

describe(renderRun, () => {
  it('names each restored group with its findings, each judgment failure, and each commit by its short hash', () => {
    const { exitCode, stderr } = renderRun({ kind: 'report', report: REPORT }, { json: false });

    expect(exitCode).toBe(0);
    expect(stderr.split('\n').slice(0, 4)).toStrictEqual([
      'memex-ingest run: restored mail/t1: its files failed validation',
      'memex-ingest run:   records/task/pay--01.md: an error',
      'memex-ingest run: could not judge mail/t2; the next run judges it again: the reply is not JSON',
      'memex-ingest run: committed abcdef0 ingest/state.json',
    ]);
  });

  it('names each group that the triage skipped or could not score, and counts the skips in the summary', () => {
    const report: IngestReport = {
      ...REPORT,
      restorations: [],
      judgeFailures: [],
      commits: [],
      triage: { model: 'openjev', threshold: 0.05 },
      triageSkips: [{ source: 'mail', group: 't1', items: ['m1'], score: 0.0123 }],
      triageFailures: [{ source: 'mail', group: 't2', items: ['m2'], kind: 'unreachable', message: 'no server' }],
    };

    const { stderr, stdout } = renderRun({ kind: 'report', report }, { json: false });

    expect(stderr.split('\n').slice(0, 3)).toStrictEqual([
      'memex-ingest run: skipped mail/t1 at triage score 0.012, below 0.05',
      'memex-ingest run: could not triage mail/t2, judged it instead: unreachable: no server',
      'memex-ingest run: the triage with openjev skipped 1 group',
    ]);
    expect(stdout).toBe('mail\tcomplete\t1\t1\t0\t0\t1\t0\t0\t0\t\n');
  });

  it('includes the judgment failures in the JSON report', () => {
    const { stdout } = renderRun({ kind: 'report', report: REPORT }, { json: true });

    expect(JSON.parse(stdout)).toMatchObject({ judgeFailures: REPORT.judgeFailures });
  });
});
