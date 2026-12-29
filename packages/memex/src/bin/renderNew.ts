import { serializeReadout } from '@williamthorsen/readout';

import type { CheckedFinding } from './checkStores.ts';
import { EXIT_FAILED, EXIT_OK } from './exitCodes.ts';
import type { NewRecordResult } from './newRecord.ts';
import { type RenderedOutput, renderFinding } from './renderCheck.ts';

/**
 * Renders the outcome of `memex record create`: the new file's path on stdout and each warning on stderr, or each
 * finding of a refused write on stderr; under `json`, one JSON document on stdout. The run fails when the write was
 * refused.
 */
export function renderNew(result: NewRecordResult, options: { readonly json: boolean }): RenderedOutput {
  if (options.json) {
    const data =
      result.kind === 'created'
        ? { path: result.path, id: result.id, warnings: result.warnings }
        : { findings: result.findings };
    return {
      exitCode: result.kind === 'created' ? EXIT_OK : EXIT_FAILED,
      stderr: '',
      stdout: `${serializeReadout({ data, sensitive: [] })}\n`,
    };
  }
  if (result.kind === 'created') {
    return { exitCode: EXIT_OK, stderr: renderLines(result.warnings), stdout: `${result.path}\n` };
  }
  return { exitCode: EXIT_FAILED, stderr: renderLines(result.findings), stdout: '' };
}

// region | Helpers

/** Renders each finding on a line of its own. */
function renderLines(findings: readonly CheckedFinding[]): string {
  return findings.map((finding) => `${renderFinding(finding)}\n`).join('');
}

// endregion | Helpers
