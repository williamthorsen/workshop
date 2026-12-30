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
  judgeFailures: [],
  contextOmitted: 0,
  dryRun: false,
};

describe(renderRun, () => {
  it('names each restored group with its findings, and each commit by its short hash', () => {
    const { exitCode, stderr } = renderRun({ kind: 'report', report: REPORT }, { json: false });

    expect(exitCode).toBe(0);
    expect(stderr.split('\n').slice(0, 3)).toStrictEqual([
      'memex-ingest run: restored mail/t1: its files failed validation',
      'memex-ingest run:   records/task/pay--01.md: an error',
      'memex-ingest run: committed abcdef0 ingest/state.json',
    ]);
  });
});
