import { serializeReadout } from '@williamthorsen/readout';

import { EXIT_FAILED, EXIT_OK } from './exitCodes.ts';
import type { GetRecordResult, NotFoundResult } from './getRecord.ts';
import type { UnopenableStore } from './openContainingStore.ts';
import type { RenderedOutput } from './renderCheck.ts';

/**
 * Renders the outcome of `memex record view`: the record's file as stored, or under `json` the record as one JSON
 * document. An id that the store does not contain fails the run with a message on stderr and nothing on stdout.
 */
export function renderGet(result: GetRecordResult, options: { readonly json: boolean }): RenderedOutput {
  if (result.kind !== 'found') return renderFailure('record view', result);
  if (options.json) {
    return { exitCode: EXIT_OK, stderr: '', stdout: `${serializeReadout({ data: result.record, sensitive: [] })}\n` };
  }
  return { exitCode: EXIT_OK, stderr: '', stdout: result.text };
}

/** Renders a lookup that could not run or did not find its record, as a failure of the named command. */
export function renderFailure(command: string, result: NotFoundResult | UnopenableStore): RenderedOutput {
  const message =
    result.kind === 'unopenable'
      ? result.message
      : `the store ${result.store} does not contain the record ${result.id}`;
  return { exitCode: EXIT_FAILED, stderr: `memex ${command}: ${message}\n`, stdout: '' };
}
