import { existsSync, readdirSync, symlinkSync } from 'node:fs';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { prepareDemoProfile } from '../prepare-demo-profile.ts';
import { markSeedChanged, readCloneRecord, readSeedMark } from '../seed-mark.ts';

const SEED_FILES = {
  'seed/Default/Cookies': 'session cookie',
  'seed/Local State': '{}',
  'seed/SingletonCookie': 'lock',
  'seed/thor-demo-seed.json': '{"changedAt":"2026-12-01T00:00:00.000Z"}',
};

describe(prepareDemoProfile, () => {
  it('copies the seed without its lock files or mark, and records the mark', () => {
    using tree = createTempTree(SEED_FILES);
    const dirs = resolveDirs(tree);

    expect(prepareDemoProfile(dirs)).toStrictEqual({ ok: true, outcome: 'cloned' });

    expect(tree.read('clones/tour/Default/Cookies')).toBe('session cookie');
    expect(readdirSync(dirs.cloneDir).toSorted()).toStrictEqual(['Default', 'Local State', 'thor-demo-clone.json']);
    expect(readCloneRecord(dirs.cloneDir)).toStrictEqual({ seedChangedAt: '2026-12-01T00:00:00.000Z' });
  });

  it('keeps a clone made from the current mark', () => {
    using tree = createTempTree(SEED_FILES);
    const dirs = resolveDirs(tree);
    prepareDemoProfile(dirs);
    tree.write('clones/tour/Default/History', 'demo state');

    expect(prepareDemoProfile(dirs)).toStrictEqual({ ok: true, outcome: 'kept' });
    expect(tree.read('clones/tour/Default/History')).toBe('demo state');
  });

  it('treats a clone of an unmarked seed as current until the seed is marked', () => {
    using tree = createTempTree({ 'seed/Local State': '{}' });
    const dirs = resolveDirs(tree);
    prepareDemoProfile(dirs);

    expect(prepareDemoProfile(dirs)).toStrictEqual({ ok: true, outcome: 'kept' });

    markSeedChanged(dirs.seedDir);
    expect(prepareDemoProfile(dirs)).toStrictEqual({ ok: true, outcome: 'cloned' });
    expect(readCloneRecord(dirs.cloneDir)).toStrictEqual({ seedChangedAt: readSeedMark(dirs.seedDir) });
  });

  it('replaces a clone made before the seed changed', () => {
    using tree = createTempTree(SEED_FILES);
    const dirs = resolveDirs(tree);
    prepareDemoProfile(dirs);
    tree.write('clones/tour/Default/History', 'demo state');
    tree.write('seed/Default/Cookies', 'new sign-in');
    markSeedChanged(dirs.seedDir, new Date('2026-12-02T00:00:00.000Z'));

    expect(prepareDemoProfile(dirs)).toStrictEqual({ ok: true, outcome: 'cloned' });
    expect(tree.read('clones/tour/Default/Cookies')).toBe('new sign-in');
    expect(existsSync(tree.resolve('clones/tour/Default/History'))).toBe(false);
  });

  it('replaces a clone that does not have a record', () => {
    using tree = createTempTree({ ...SEED_FILES, 'clones/tour/Default/Cookies': 'stale' });
    const dirs = resolveDirs(tree);

    expect(prepareDemoProfile(dirs)).toStrictEqual({ ok: true, outcome: 'cloned' });
    expect(tree.read('clones/tour/Default/Cookies')).toBe('session cookie');
  });

  it('creates an empty clone when the seed does not exist', () => {
    using tree = createTempTree({ 'clones/': '' });
    const dirs = resolveDirs(tree);

    expect(prepareDemoProfile(dirs)).toStrictEqual({ ok: true, outcome: 'cloned' });
    expect(readdirSync(dirs.cloneDir)).toStrictEqual(['thor-demo-clone.json']);
    expect(readCloneRecord(dirs.cloneDir)).toStrictEqual({ seedChangedAt: undefined });
  });

  it('refuses to copy a seed that a running Chrome holds open', () => {
    using tree = createTempTree(SEED_FILES);
    const dirs = resolveDirs(tree);
    symlinkSync(`host-${process.pid}`, tree.resolve('seed/SingletonLock'));

    expect(prepareDemoProfile(dirs)).toStrictEqual({
      ok: false,
      message: `Chrome is running on ${dirs.seedDir} (pid ${process.pid}); quit that Chrome completely, then retry`,
    });
    expect(existsSync(dirs.cloneDir)).toBe(false);
  });

  it('copies a seed whose lock is stale', () => {
    using tree = createTempTree(SEED_FILES);
    const dirs = resolveDirs(tree);
    symlinkSync('host-2147483646', tree.resolve('seed/SingletonLock'));

    expect(prepareDemoProfile(dirs)).toStrictEqual({ ok: true, outcome: 'cloned' });
    expect(existsSync(tree.resolve('clones/tour/SingletonLock'))).toBe(false);
  });

  it('refuses to replace an out-of-date clone that a running Chrome holds open', () => {
    using tree = createTempTree({ ...SEED_FILES, 'clones/tour/Default/Cookies': 'stale' });
    const dirs = resolveDirs(tree);
    symlinkSync(`host-${process.pid}`, tree.resolve('clones/tour/SingletonLock'));

    const preparation = prepareDemoProfile(dirs);

    expect(preparation).toMatchObject({ ok: false, message: expect.stringContaining(dirs.cloneDir) });
    expect(tree.read('clones/tour/Default/Cookies')).toBe('stale');
  });

  it('leaves no copy in progress behind', () => {
    using tree = createTempTree(SEED_FILES);
    const dirs = resolveDirs(tree);

    prepareDemoProfile(dirs);

    expect(readdirSync(tree.resolve('clones'))).toStrictEqual(['tour']);
  });
});

// region | Helpers

/** Returns the seed and the `tour` clone inside `tree`. */
function resolveDirs(tree: TempTree): { cloneDir: string; seedDir: string } {
  return { cloneDir: tree.resolve('clones/tour'), seedDir: tree.resolve('seed') };
}

// endregion | Helpers
