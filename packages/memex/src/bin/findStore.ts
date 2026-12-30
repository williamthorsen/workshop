import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { findStoreRoot } from '../store/findStoreRoot.ts';
import { MANIFEST_PATH } from '../store/readManifest.ts';

/**
 * Returns the nearest directory, from `cwd` upward, that contains a store's manifest, or throws a `UsageError` that
 * ends with `remedy` when none does.
 */
export function findContainingStore(cwd: string, remedy: string): string {
  const root = findStoreRoot(cwd);
  if (root !== undefined) return root;
  throw new UsageError(`neither ${cwd} nor any directory above it contains ${MANIFEST_PATH}; ${remedy}`);
}
