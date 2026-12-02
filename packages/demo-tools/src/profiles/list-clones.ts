import { readdirSync } from 'node:fs';
import path from 'node:path';

/** A demo's clone of the seed. */
export interface Clone {
  readonly demo: string;
  readonly dir: string;
}

/**
 * Lists the clones under `cloneRoot`, sorted by demo. An entry whose name starts with `.` is a copy in progress or one
 * left by a crash, not a clone.
 */
export function listClones(cloneRoot: string): Clone[] {
  let entries;
  try {
    entries = readdirSync(cloneRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => ({ demo: entry.name, dir: path.join(cloneRoot, entry.name) }))
    .toSorted((a, b) => a.demo.localeCompare(b.demo));
}
