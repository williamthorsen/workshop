import fs from 'node:fs';
import path from 'node:path';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { MANIFEST_PATH } from '../store/readManifest.ts';

/**
 * Returns the nearest directory, from `cwd` upward, that contains a store's manifest, or throws a `UsageError` that
 * ends with `remedy` when none does.
 */
export function findContainingStore(cwd: string, remedy: string): string {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, MANIFEST_PATH))) return dir;
    if (path.dirname(dir) === dir) break;
  }
  throw new UsageError(`neither ${cwd} nor any directory above it contains ${MANIFEST_PATH}; ${remedy}`);
}
