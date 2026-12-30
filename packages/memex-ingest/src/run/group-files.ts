import fs from 'node:fs/promises';
import path from 'node:path';

import type { WriteOutcome } from './outcomes.ts';

/** The contents of files, by their path relative to the store's root, as a group found them before writing. */
export type FileSnapshot = ReadonlyMap<string, Buffer>;

/**
 * Returns a group's files to their state before its writes: deletes each file that the group created, and writes
 * back the snapshot of each file that it updated.
 */
export async function restoreFiles(
  storeDir: string,
  writes: readonly WriteOutcome[],
  snapshot: FileSnapshot,
): Promise<void> {
  for (const write of writes) {
    if (write.action === 'create') await fs.rm(path.join(storeDir, write.path), { force: true });
  }
  for (const [file, content] of snapshot) await fs.writeFile(path.join(storeDir, file), content);
}

/** Reads the current contents of the files that a group may update. */
export async function snapshotFiles(storeDir: string, files: readonly string[]): Promise<FileSnapshot> {
  const snapshot = new Map<string, Buffer>();
  const unique = new Set(files);
  for (const file of unique) snapshot.set(file, await fs.readFile(path.join(storeDir, file)));
  return snapshot;
}
