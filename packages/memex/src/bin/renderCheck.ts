import { serializeReadout } from '@williamthorsen/readout';

import type { CheckedFinding, CheckResult } from './checkStores.ts';
import { EXIT_FAILED, EXIT_OK } from './exitCodes.ts';

/**
 * Renders the outcome of `memex store check`: one line per finding and a summary that names the checked stores, or one
 * JSON document under `json`. The run fails when a finding is an error or when the stores could not be opened.
 */
export function renderCheck(result: CheckResult, options: { readonly json: boolean }): RenderedOutput {
  if (result.kind === 'unopenable') {
    return { exitCode: EXIT_FAILED, stderr: `memex store check: ${result.message}\n`, stdout: '' };
  }
  const exitCode = result.errors > 0 ? EXIT_FAILED : EXIT_OK;
  if (options.json) {
    const data = { findings: result.findings, errors: result.errors, warnings: result.warnings };
    return { exitCode, stderr: '', stdout: `${serializeReadout({ data, sensitive: [] })}\n` };
  }
  const summary = `memex store check: ${result.stores.join(', ')}: ${count(result.errors, 'error')}, ${count(result.warnings, 'warning')}\n`;
  return {
    exitCode,
    stderr: summary,
    stdout: result.findings.map((finding) => `${renderFinding(finding)}\n`).join(''),
  };
}

/** The text that a command writes to each stream, and the exit code with which it ends. */
export interface RenderedOutput {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

/** Renders a finding as its file, relative to the working directory, followed by its severity, code, and message. */
export function renderFinding(finding: CheckedFinding): string {
  const file = finding.store === undefined || finding.store === '.' ? finding.path : `${finding.store}/${finding.path}`;
  return `${file}: ${finding.severity} ${finding.code}: ${finding.message}`;
}

// region | Helpers

/** Returns the count with its noun, plural unless the count is 1. */
function count(value: number, noun: string): string {
  return `${value} ${noun}${value === 1 ? '' : 's'}`;
}

// endregion | Helpers
