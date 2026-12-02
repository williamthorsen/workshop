import { existsSync, readdirSync, symlinkSync } from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { listClones } from '../list-clones.ts';
import { removeClone, resetProfileDir, resetSeedAndClones } from '../reset-profiles.ts';
import { readSeedMark } from '../seed-mark.ts';

const PROFILES = {
  'clones/.tour.partial-1/Local State': '{}',
  'clones/intro/Local State': '{}',
  'clones/tour/Local State': '{}',
  'seed/Default/Cookies': 'session cookie',
};

describe(listClones, () => {
  it('lists each clone by demo, without copies in progress', () => {
    using tree = createTempTree(PROFILES);

    expect(listClones(tree.resolve('clones'))).toStrictEqual([
      { demo: 'intro', dir: tree.resolve('clones/intro') },
      { demo: 'tour', dir: tree.resolve('clones/tour') },
    ]);
  });

  it('returns an empty list when the clone root does not exist', () => {
    using tree = createTempTree({});

    expect(listClones(tree.resolve('clones'))).toStrictEqual([]);
  });
});

describe(resetSeedAndClones, () => {
  it('empties and marks the seed, and removes every clone', () => {
    using tree = createTempTree(PROFILES);
    const seedDir = tree.resolve('seed');

    expect(resetSeedAndClones({ cloneRoot: tree.resolve('clones'), seedDir })).toStrictEqual({ ok: true });

    expect(readdirSync(seedDir)).toStrictEqual(['thor-demo-seed.json']);
    expect(readSeedMark(seedDir)).toBeDefined();
    expect(existsSync(tree.resolve('clones'))).toBe(false);
  });

  it('refuses before removing anything when a running Chrome holds a clone open', () => {
    using tree = createTempTree(PROFILES);
    symlinkSync(`host-${process.pid}`, tree.resolve('clones/tour/SingletonLock'));

    const outcome = resetSeedAndClones({ cloneRoot: tree.resolve('clones'), seedDir: tree.resolve('seed') });

    expect(outcome).toMatchObject({ ok: false, message: expect.stringContaining(tree.resolve('clones/tour')) });
    expect(tree.read('seed/Default/Cookies')).toBe('session cookie');
    expect(existsSync(tree.resolve('clones/intro'))).toBe(true);
  });
});

describe(removeClone, () => {
  it('removes the one clone', () => {
    using tree = createTempTree(PROFILES);

    expect(removeClone(tree.resolve('clones/tour'))).toStrictEqual({ ok: true });

    expect(readdirSync(tree.resolve('clones')).toSorted()).toStrictEqual(['.tour.partial-1', 'intro']);
  });

  it('refuses while a running Chrome holds the clone open', () => {
    using tree = createTempTree(PROFILES);
    symlinkSync(`host-${process.pid}`, tree.resolve('clones/tour/SingletonLock'));

    expect(removeClone(tree.resolve('clones/tour'))).toMatchObject({ ok: false });
    expect(existsSync(tree.resolve('clones/tour/Local State'))).toBe(true);
  });
});

describe(resetProfileDir, () => {
  it('leaves the profile empty', () => {
    using tree = createTempTree(PROFILES);

    expect(resetProfileDir(tree.resolve('seed'))).toStrictEqual({ ok: true });

    expect(readdirSync(tree.resolve('seed'))).toStrictEqual([]);
  });
});
