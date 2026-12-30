import fs from 'node:fs';
import path from 'node:path';

import { MANIFEST_PATH } from './readManifest.ts';

/**
 * Returns the nearest directory, from `start` upward, that contains a store's manifest, or `undefined` when none
 * does.
 */
export function findStoreRoot(start: string): string | undefined {
  for (let dir = path.resolve(start); ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, MANIFEST_PATH))) return dir;
    if (path.dirname(dir) === dir) return undefined;
  }
}
