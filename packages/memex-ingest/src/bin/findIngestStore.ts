import { findStoreRoot } from '@williamthorsen/memex';
import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

/**
 * Returns the nearest directory, from `cwd` upward, that contains a memex store's `store.yaml`, or throws a
 * `UsageError` that names the command to run inside a store.
 */
export function findIngestStore(cwd: string, command: string): string {
  const root = findStoreRoot(cwd);
  if (root !== undefined) return root;
  throw new UsageError(
    `neither ${cwd} nor any directory above it contains store.yaml; run memex-ingest ${command} inside a store`,
  );
}
