import { mkdirSync, rmSync } from 'node:fs';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { describeLiveLock, findLiveLock } from './find-live-lock.ts';
import { listClones } from './list-clones.ts';
import { markSeedChanged } from './seed-mark.ts';

/** The outcome of a reset: done, refused before anything was removed, or failed with the filesystem's reason. */
export type ResetOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };

/** Removes one demo's clone, which its next probe or render copies again from the seed. */
export function removeClone(cloneDir: string): ResetOutcome {
  const refusal = findRefusal([cloneDir]);
  if (refusal !== undefined) return refusal;

  return performReset(cloneDir, () => rmSync(cloneDir, { force: true, recursive: true }));
}

/** Wipes a profile that `AIDEMO_CHROME_PROFILE` names, leaving it empty. */
export function resetProfileDir(profileDir: string): ResetOutcome {
  const refusal = findRefusal([profileDir]);
  if (refusal !== undefined) return refusal;

  return performReset(profileDir, () => {
    rmSync(profileDir, { force: true, recursive: true });
    mkdirSync(profileDir, { recursive: true });
  });
}

/**
 * Wipes the seed, marks it changed, and removes every clone under `cloneRoot`, including copies left by a crash.
 * Refuses before removing anything when a Chrome holds any of them open.
 */
export function resetSeedAndClones({ cloneRoot, seedDir }: { cloneRoot: string; seedDir: string }): ResetOutcome {
  const refusal = findRefusal([seedDir, ...listClones(cloneRoot).map((clone) => clone.dir)]);
  if (refusal !== undefined) return refusal;

  return performReset(seedDir, () => {
    rmSync(seedDir, { force: true, recursive: true });
    markSeedChanged(seedDir);
    rmSync(cloneRoot, { force: true, recursive: true });
  });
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

/** Runs `reset` on `profileDir`, reporting a filesystem failure as an outcome. */
function performReset(profileDir: string, reset: () => void): ResetOutcome {
  try {
    reset();
  } catch (error) {
    return { ok: false, message: `cannot reset ${profileDir}: ${describeError(error)}` };
  }
  return { ok: true };
}

// endregion | Helpers
