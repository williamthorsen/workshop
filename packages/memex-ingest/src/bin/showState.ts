import type { SourceState } from '../model/types.ts';
import { IngestStateError, readIngestState } from '../state/readIngestState.ts';
import { compareCodePoints } from '../text/compareCodePoints.ts';
import { findIngestStore } from './findIngestStore.ts';

/** One source's entry as `memex-ingest state show` shows it. */
export interface ShownSource extends SourceState {
  readonly id: string;
}

/** The sources that `memex-ingest state show` found, in code-point order of id, or why the state cannot be read. */
export type StateResult =
  | { readonly kind: 'state'; readonly sources: readonly ShownSource[] }
  | { readonly kind: 'invalid'; readonly message: string };

/**
 * Returns each source's entry in the ingestion state of the store that contains `cwd`. It does not take the state's
 * lock, because a run replaces the state file by a rename and never leaves it partly written.
 */
export async function showState(cwd: string): Promise<StateResult> {
  const storeDir = findIngestStore(cwd, 'state show');
  let state;
  try {
    state = await readIngestState(storeDir);
  } catch (error) {
    if (error instanceof IngestStateError) return { kind: 'invalid', message: error.message };
    throw error;
  }
  const sources = Object.entries(state)
    .toSorted(([a], [b]) => compareCodePoints(a, b))
    .map(([id, entry]) => ({ id, ...entry }));
  return { kind: 'state', sources };
}
