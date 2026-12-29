import { serializeReadout } from '@williamthorsen/readout';

import { EXIT_FAILED, EXIT_OK } from './exitCodes.ts';
import type { FixResult, Repair } from './fixStore.ts';
import { type RenderedOutput, renderFinding } from './renderCheck.ts';

/**
 * Renders the outcome of `memex store fix`: one line per repair on stdout, then each finding that it could not repair
 * and a summary on stderr, or under `json` one JSON document on stdout. The run fails when a finding is an error, such
 * as a bare slug that does not resolve to one record.
 */
export function renderFix(result: FixResult, options: { readonly json: boolean }): RenderedOutput {
  if (result.kind === 'unopenable') {
    return { exitCode: EXIT_FAILED, stderr: `memex store fix: ${result.message}\n`, stdout: '' };
  }
  const exitCode = result.findings.some((finding) => finding.severity === 'error') ? EXIT_FAILED : EXIT_OK;
  if (options.json) {
    const data = { repairs: result.repairs, findings: result.findings, written: result.written };
    return { exitCode, stderr: '', stdout: `${serializeReadout({ data, sensitive: [] })}\n` };
  }
  const findings = result.findings.map((finding) => `${renderFinding(finding)}\n`).join('');
  return {
    exitCode,
    stderr: `${findings}${renderSummary(result.repairs.length, result.records, result.dryRun)}\n`,
    stdout: result.repairs.map((repair) => `${renderRepair(repair)}\n`).join(''),
  };
}

// region | Helpers

/** Returns the count with its noun, plural unless the count is 1. */
function count(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? '' : 's'}`;
}

/** Renders a repair as its file, its field or line, and the text before and after. */
function renderRepair(repair: Repair): string {
  const where = repair.field ?? `line ${String(repair.line)}`;
  return `${repair.path}: ${where}: ${repair.from} -> ${repair.to}`;
}

/** Renders the closing line: the repairs made, those that a dry run would make, or that there is nothing to fix. */
function renderSummary(repairs: number, records: number, dryRun: boolean): string {
  if (repairs === 0) return 'memex store fix: nothing to fix';
  const made = `${count(repairs, 'repair')} in ${count(records, 'record')}`;
  return dryRun
    ? `memex store fix: would make ${made}; run without --dry-run to write them`
    : `memex store fix: made ${made}`;
}

// endregion | Helpers
