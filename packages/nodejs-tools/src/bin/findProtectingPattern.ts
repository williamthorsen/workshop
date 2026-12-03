import path from 'node:path';

import type { ProtectEntry } from './readProtectList.ts';

/**
 * Finds the first protect-list entry whose glob, or its resolved glob, matches a directory or any of its ancestors,
 * so that a pattern protects the directory that it names and everything beneath it.
 *
 * @internal
 */
export function findProtectingPattern(dir: string, entries: readonly ProtectEntry[]): ProtectEntry | undefined {
  const chain = listSelfAndAncestors(dir);

  return entries.find((entry) =>
    listGlobs(entry).some((glob) => chain.some((candidate) => path.matchesGlob(candidate, glob))),
  );
}

// region | Helpers

/** Lists the globs that an entry matches with: its glob, then its resolved glob when it has one. */
function listGlobs(entry: ProtectEntry): string[] {
  return entry.resolvedGlob === undefined ? [entry.glob] : [entry.glob, entry.resolvedGlob];
}

/** Lists a directory and each of its ancestors, up to the filesystem root. */
function listSelfAndAncestors(dir: string): string[] {
  const chain: string[] = [];
  let current = path.resolve(dir);

  for (;;) {
    chain.push(current);
    const parent = path.dirname(current);
    if (parent === current) return chain;
    current = parent;
  }
}

// endregion | Helpers
