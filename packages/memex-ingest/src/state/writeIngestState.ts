import fs from 'node:fs/promises';
import path from 'node:path';

import type { IngestState } from '../model/types.ts';
import { compareCodePoints } from '../text/compareCodePoints.ts';
import { STATE_PATH } from './readIngestState.ts';
import type { RawIngestState } from './stateSchema.ts';

/** Writes back the committed text of `ingest/state.json`, or removes the file when HEAD does not contain it. */
export async function restoreIngestStateText(storeDir: string, text: string | undefined): Promise<void> {
  const file = path.join(storeDir, STATE_PATH);
  if (text === undefined) await fs.rm(file, { force: true });
  else await fs.writeFile(file, text);
}

/** Renders a state as the text of `ingest/state.json`. */
export function serializeIngestState(state: IngestState): string {
  const raw: RawIngestState = {
    version: 1,
    sources: Object.fromEntries(
      Object.keys(state)
        .toSorted(compareCodePoints)
        .flatMap((id) => {
          const entry = state[id];
          if (entry === undefined) return [];
          return [[id, { cursor: entry.cursor, watermark: entry.watermark, 'read-at': entry.readAt }]];
        }),
    ),
  };
  return `${JSON.stringify(raw, undefined, 2)}\n`;
}

/**
 * Writes the ingestion state of the store at `storeDir` through a sibling temporary file that it renames over
 * `ingest/state.json`, so that a reader never sees a partial file. Source ids are written in code-point order.
 */
export async function writeIngestState(storeDir: string, state: IngestState, pid: number): Promise<void> {
  const file = path.join(storeDir, STATE_PATH);
  const temporary = `${file}.${pid}.tmp`;
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(temporary, serializeIngestState(state));
  await fs.rename(temporary, file);
}
