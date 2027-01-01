import { serializeReadout } from '@williamthorsen/readout';

import type { IngestReport, SourceReport } from '../run/runIngest.ts';
import { STATE_PATH } from '../state/readIngestState.ts';
import { EXIT_FAILED, EXIT_OK } from './exitCodes.ts';
import type { RunSourcesExamples, RunSourcesResult } from './runSources.ts';
import type { RenderedOutput } from './writeOutput.ts';

/**
 * Renders what `memex-ingest run` did: one tab-separated line per source on stdout, and on stderr a line per record
 * written, proposal, rejected action, restored group, judgment failure, and commit, then a summary; or under `json` the
 * report alone on stdout. A run in which a source could not be read exits 1 and names those sources on stderr in either
 * form.
 */
export function renderRun(result: RunSourcesResult, options: { readonly json: boolean }): RenderedOutput {
  if (result.kind === 'failed') {
    return { exitCode: EXIT_FAILED, stderr: `memex-ingest run: ${result.message}\n`, stdout: '' };
  }
  const { examples, report } = result;
  const unreadable = report.sources.filter((source) => source.status === 'unreadable').map((source) => source.id);
  const failure = unreadable.length === 0 ? '' : `memex-ingest run: could not read ${unreadable.join(', ')}\n`;
  const exitCode = unreadable.length === 0 ? EXIT_OK : EXIT_FAILED;
  if (options.json) {
    const data = examples === undefined ? report : { ...report, examples };
    return { exitCode, stderr: failure, stdout: `${serializeReadout({ data, sensitive: [] })}\n` };
  }
  return {
    exitCode,
    stderr: prefixLines([...renderOutcomes(report), ...renderSummary(report, examples)]) + failure,
    stdout: report.sources.map((source) => renderLine(source, report)).join(''),
  };
}

// region | Helpers

/** Prefixes each line with the command's name and ends it with a newline. */
function prefixLines(lines: readonly string[]): string {
  return lines.map((line) => `memex-ingest run: ${line}\n`).join('');
}

/**
 * Renders a source as its id, status, items read, new, excluded, recorded, and judged, its records written,
 * proposals, and rejected actions, and its error, separated by tabs.
 */
function renderLine(source: SourceReport, report: IngestReport): string {
  function own(outcome: { readonly source: string }): boolean {
    return outcome.source === source.id;
  }
  return [
    source.id,
    source.status,
    source.read,
    source.new,
    source.excluded,
    source.recorded,
    source.judged,
    report.writes.filter(own).length,
    report.proposals.filter(own).length,
    report.rejections.filter(own).length,
    source.error ?? '',
  ]
    .join('\t')
    .concat('\n');
}

/**
 * Renders a line per group that the triage skipped or could not score, record written, proposal, rejected action,
 * restored group, judgment failure, and commit, with an indented line per memex finding.
 */
function renderOutcomes(report: IngestReport): string[] {
  const lines: string[] = [];
  const threshold = report.triage?.threshold;
  for (const skip of report.triageSkips) {
    lines.push(`skipped ${skip.source}/${skip.group} at triage score ${skip.score.toFixed(3)}, below ${threshold}`);
  }
  for (const failure of report.triageFailures) {
    lines.push(
      `could not triage ${failure.source}/${failure.group}, judged it instead: ${failure.kind}: ${failure.message}`,
    );
  }
  for (const write of report.writes) {
    const kind = write.kind === undefined ? write.recordType : `${write.recordType}/${write.kind}`;
    const evidence = write.evidence ? ` (evidence of ${write.items.join(', ')})` : '';
    lines.push(`${write.action === 'create' ? 'created' : 'updated'} ${kind} ${write.path}${evidence}`);
  }
  for (const proposal of report.proposals) {
    lines.push(`proposed for ${proposal.source}/${proposal.group}: ${proposal.summary}`);
  }
  for (const rejection of report.rejections) {
    lines.push(`rejected ${rejection.action} for ${rejection.source}/${rejection.group}: ${rejection.reason}`);
    const findings = rejection.findings ?? [];
    for (const finding of findings) lines.push(`  ${finding}`);
  }
  for (const restoration of report.restorations) {
    lines.push(`restored ${restoration.source}/${restoration.group}: its files failed validation`);
    for (const finding of restoration.findings) lines.push(`  ${finding}`);
  }
  for (const failure of report.judgeFailures) {
    lines.push(`could not judge ${failure.source}/${failure.group}; the next run judges it again: ${failure.reason}`);
  }
  for (const commit of report.commits) {
    const subject = commit.group === undefined ? STATE_PATH : `${commit.source}/${commit.group}`;
    lines.push(`committed ${commit.hash.slice(0, 7)} ${subject}`);
  }
  return lines;
}

/**
 * Renders the lines that state what the run changed: the state file, a replaced lock, an exhausted budget, the
 * records that the context's bound left out, a dry run, the groups that the triage skipped, and the examples written.
 */
function renderSummary(report: IngestReport, examples: RunSourcesExamples | undefined): string[] {
  const lines: string[] = [];
  if (report.lockReclaimed !== undefined) {
    const { host, pid, startedAt } = report.lockReclaimed;
    lines.push(`replaced the stale lock of pid ${pid} on ${host}, started at ${startedAt}`);
  }
  if (report.budgetExhausted) lines.push('spent the budget; the next run judges the groups that this one did not');
  if (report.contextOmitted > 0) lines.push(`the context bound left out ${report.contextOmitted} records`);
  if (report.dryRun) lines.push('dry run: wrote no records to the store');
  if (report.triage !== undefined) {
    const skips = report.triageSkips.length;
    lines.push(`the triage with ${report.triage.model} skipped ${skips} ${skips === 1 ? 'group' : 'groups'}`);
  }
  if (examples !== undefined) {
    lines.push(`wrote ${examples.written} ${examples.written === 1 ? 'example' : 'examples'} to ${examples.path}`);
  }
  const calls = `${report.judgeCalls} judge ${report.judgeCalls === 1 ? 'call' : 'calls'}`;
  lines.push(`${calls}; ${report.stateWritten ? 'wrote ingest/state.json' : 'left ingest/state.json unchanged'}`);
  return lines;
}

// endregion | Helpers
