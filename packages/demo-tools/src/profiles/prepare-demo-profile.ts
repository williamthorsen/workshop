import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { describeLiveLock, findLiveLock } from './find-live-lock.ts';
import { readCloneRecord, readSeedMark, SEED_MARK_FILE, writeCloneRecord } from './seed-mark.ts';

/** The outcome of preparing a demo's clone: kept as current, copied from the seed, or refused with the reason. */
export type ProfilePreparation =
  { readonly ok: true; readonly outcome: 'cloned' | 'kept' } | { readonly ok: false; readonly message: string };

/**
 * Makes `cloneDir` a current copy of `seedDir`: keeps a clone made from the seed's current mark, and otherwise copies
 * the seed, without Chrome's `Singleton*` lock files, into a sibling that it renames into place, so that a crash or a
 * concurrent run never leaves a partial clone at `cloneDir`. Refuses while a Chrome holds the seed or the clone open.
 */
export function prepareDemoProfile({ cloneDir, seedDir }: { cloneDir: string; seedDir: string }): ProfilePreparation {
  const seedMark = readSeedMark(seedDir);
  const record = readCloneRecord(cloneDir);
  if (record !== undefined && record.seedChangedAt === seedMark) return { ok: true, outcome: 'kept' };

  const seedPid = findLiveLock(seedDir);
  if (seedPid !== undefined) return { ok: false, message: describeLiveLock(seedDir, seedPid) };

  const clonePid = findLiveLock(cloneDir);
  if (clonePid !== undefined) return { ok: false, message: describeLiveLock(cloneDir, clonePid) };

  const partialDir = path.join(path.dirname(cloneDir), `.${path.basename(cloneDir)}.partial-${process.pid}`);
  try {
    mkdirSync(path.dirname(cloneDir), { recursive: true });
    rmSync(partialDir, { force: true, recursive: true });
    copySeed(seedDir, partialDir);
    writeCloneRecord(partialDir, seedMark);
    rmSync(cloneDir, { force: true, recursive: true });
    if (!moveIntoPlace(partialDir, cloneDir)) rmSync(partialDir, { force: true, recursive: true });
  } catch (error) {
    rmSync(partialDir, { force: true, recursive: true });
    return { ok: false, message: `cannot clone ${seedDir} into ${cloneDir}: ${describeError(error)}` };
  }

  return { ok: true, outcome: 'cloned' };
}

// region | Helpers

/** Copies the seed to `targetDir`, or creates `targetDir` empty when the seed does not exist yet. */
function copySeed(seedDir: string, targetDir: string): void {
  if (!existsSync(seedDir)) {
    mkdirSync(targetDir, { recursive: true });
    return;
  }

  cpSync(seedDir, targetDir, {
    filter: (source) => {
      const name = path.basename(source);
      if (name.startsWith('Singleton')) return false;
      return !(name === SEED_MARK_FILE && path.dirname(source) === seedDir);
    },
    recursive: true,
  });
}

/**
 * Renames `sourceDir` to `targetDir`, returning `false` when a concurrent run of the same demo put a clone there first.
 */
function moveIntoPlace(sourceDir: string, targetDir: string): boolean {
  try {
    renameSync(sourceDir, targetDir);
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && (error.code === 'ENOTEMPTY' || error.code === 'EEXIST')) {
      return false;
    }
    throw error;
  }
}

// endregion | Helpers
