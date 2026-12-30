import { serializeReadout } from '@williamthorsen/readout';

import type { IngestReport, SourceReport } from '../run/runIngest.ts';
import { EXIT_FAILED, EXIT_OK } from './exitCodes.ts';
import type { RunFeedResult } from './runFeed.ts';
import type { RenderedOutput } from './writeOutput.ts';

/**
 * Renders what `memex-ingest run` did: one tab-separated line per source on stdout and a summary on stderr, or under
 * `json` the report alone on stdout. A run in which a source could not be read exits 1 and names those sources on
 * stderr in either form.
 */
export function renderRun(result: RunFeedResult, options: { readonly json: boolean }): RenderedOutput {
  if (result.kind === 'failed') {
    return { exitCode: EXIT_FAILED, stderr: `memex-ingest run: ${result.message}\n`, stdout: '' };
  }
  const { report } = result;
  const unreadable = report.sources.filter((source) => source.status === 'unreadable').map((source) => source.id);
  const failure = unreadable.length === 0 ? '' : `memex-ingest run: could not read ${unreadable.join(', ')}\n`;
  const exitCode = unreadable.length === 0 ? EXIT_OK : EXIT_FAILED;
  if (options.json) {
    return { exitCode, stderr: failure, stdout: `${serializeReadout({ data: report, sensitive: [] })}\n` };
  }
  return { exitCode, stderr: renderSummary(report) + failure, stdout: report.sources.map(renderLine).join('') };
}

// region | Helpers

/** Renders a source as its id, status, items read, new, excluded, and judged, and its error, separated by tabs. */
function renderLine(source: SourceReport): string {
  return [source.id, source.status, source.read, source.new, source.excluded, source.judged, source.error ?? '']
    .join('\t')
    .concat('\n');
}

/** Renders the lines that state what the run changed: the state file, a replaced lock, and an exhausted budget. */
function renderSummary(report: IngestReport): string {
  const lines: string[] = [];
  if (report.lockReclaimed !== undefined) {
    const { host, pid, startedAt } = report.lockReclaimed;
    lines.push(`replaced the stale lock of pid ${pid} on ${host}, started at ${startedAt}`);
  }
  if (report.budgetExhausted) lines.push('spent the budget; the next run judges the groups that this one did not');
  const calls = `${report.judgeCalls} judge ${report.judgeCalls === 1 ? 'call' : 'calls'}`;
  lines.push(`${calls}; ${report.stateWritten ? 'wrote ingest/state.json' : 'left ingest/state.json unchanged'}`);
  return lines.map((line) => `memex-ingest run: ${line}\n`).join('');
}

// endregion | Helpers
