import { serializeReadout } from '@williamthorsen/readout';

import { EXIT_FAILED, EXIT_OK } from './exitCodes.ts';
import type { ShownSource, StateResult } from './showState.ts';
import type { RenderedOutput } from './writeOutput.ts';

/**
 * Renders what `memex-ingest state show` found: one tab-separated line per source, or under `json` one JSON document.
 * An empty state prints nothing in text and succeeds.
 */
export function renderState(result: StateResult, options: { readonly json: boolean }): RenderedOutput {
  if (result.kind === 'invalid') {
    return { exitCode: EXIT_FAILED, stderr: `memex-ingest state show: ${result.message}\n`, stdout: '' };
  }
  if (options.json) {
    const data = { sources: result.sources };
    return { exitCode: EXIT_OK, stderr: '', stdout: `${serializeReadout({ data, sensitive: [] })}\n` };
  }
  return { exitCode: EXIT_OK, stderr: '', stdout: result.sources.map(renderLine).join('') };
}

// region | Helpers

/**
 * Renders a source as its id, its read time, its cursor, its watermark's time, and the count of items that the
 * watermark lists; a `null` read time or cursor is an empty field, so that a cursor of `-` stays unambiguous.
 */
function renderLine(source: ShownSource): string {
  return [source.id, source.readAt ?? '', source.cursor ?? '', source.watermark.time, source.watermark.items.length]
    .join('\t')
    .concat('\n');
}

// endregion | Helpers
