import { serializeReadout } from '@williamthorsen/readout';

import { EXIT_OK } from './exitCodes.ts';
import type { ListedRecord, RecordsResult } from './queryRecords.ts';
import type { RenderedOutput } from './renderCheck.ts';
import { renderFailure } from './renderGet.ts';

/**
 * Renders the records that `memex record list`, `referrers`, or `find` found: one line per record, its path and its
 * title separated by a tab, or under `json` one JSON document. An empty result prints nothing and succeeds.
 */
export function renderRecords(
  command: string,
  result: RecordsResult,
  options: { readonly json: boolean },
): RenderedOutput {
  if (result.kind !== 'records') return renderFailure(command, result);
  if (options.json) {
    const data = { records: result.records };
    return { exitCode: EXIT_OK, stderr: '', stdout: `${serializeReadout({ data, sensitive: [] })}\n` };
  }
  return { exitCode: EXIT_OK, stderr: '', stdout: result.records.map(renderLine).join('') };
}

// region | Helpers

/** Renders a record as its path and its title, separated by a tab. */
function renderLine(record: ListedRecord): string {
  const title = record.fields['title'];
  return `${record.path}\t${typeof title === 'string' ? title : ''}\n`;
}

// endregion | Helpers
