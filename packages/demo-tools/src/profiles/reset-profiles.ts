import { mkdirSync, rmSync } from 'node:fs';

import { describeLiveLock, findLiveLock } from './find-live-lock.ts';
import { listClones } from './list-clones.ts';
import { markSeedChanged } from './seed-mark.ts';

/** The outcome of a reset: done, or refused before anything was removed. */
export type ResetOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };

/** Removes one demo's clone, which its next probe or render copies again from the seed. */
export function removeClone(cloneDir: string): ResetOutcome {
  const refusal = findRefusal([cloneDir]);
  if (refusal !== undefined) return refusal;

  rmSync(cloneDir, { force: true, recursive: true });
  return { ok: true };
}

/** Wipes a profile that `AIDEMO_CHROME_PROFILE` names, leaving it empty. */
export function resetProfileDir(profileDir: string): ResetOutcome {
  const refusal = findRefusal([profileDir]);
  if (refusal !== undefined) return refusal;

  rmSync(profileDir, { force: true, recursive: true });
  mkdirSync(profileDir, { recursive: true });
  return { ok: true };
}

/**
 * Wipes the seed, marks it changed, and removes every clone under `cloneRoot`, including copies left by a crash.
 * Refuses before removing anything when a Chrome holds any of them open.
 */
export function resetSeedAndClones({ cloneRoot, seedDir }: { cloneRoot: string; seedDir: string }): ResetOutcome {
  const refusal = findRefusal([seedDir, ...listClones(cloneRoot).map((clone) => clone.dir)]);
  if (refusal !== undefined) return refusal;

  rmSync(seedDir, { force: true, recursive: true });
  markSeedChanged(seedDir);
  rmSync(cloneRoot, { force: true, recursive: true });
  return { ok: true };
}

// region | Helpers

/** Returns a refusal naming the first of `profileDirs` that a running Chrome holds open, or `undefined`. */
function findRefusal(profileDirs: readonly string[]): ResetOutcome | undefined {
  for (const profileDir of profileDirs) {
    const pid = findLiveLock(profileDir);
    if (pid !== undefined) return { ok: false, message: describeLiveLock(profileDir, pid) };
  }
  return undefined;
}

// endregion | Helpers
