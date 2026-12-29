import { serializeReadout } from '@williamthorsen/readout';

import { EXIT_FAILED, EXIT_OK } from './exitCodes.ts';
import type { InitStoreResult } from './initStore.ts';
import { type RenderedOutput, renderFinding } from './renderCheck.ts';

/**
 * Renders the outcome of `memex store init`: the manifest's path on stdout, or each finding of a refused write on
 * stderr; under `json`, one JSON document on stdout. The run fails when the write was refused.
 */
export function renderInit(result: InitStoreResult, options: { readonly json: boolean }): RenderedOutput {
  const exitCode = result.kind === 'created' ? EXIT_OK : EXIT_FAILED;
  if (options.json) {
    const data =
      result.kind === 'created' ? { path: result.path, manifest: result.manifest } : { findings: result.findings };
    return { exitCode, stderr: '', stdout: `${serializeReadout({ data, sensitive: [] })}\n` };
  }
  if (result.kind === 'created') return { exitCode, stderr: '', stdout: `${result.path}\n` };
  return { exitCode, stderr: result.findings.map((finding) => `${renderFinding(finding)}\n`).join(''), stdout: '' };
}
