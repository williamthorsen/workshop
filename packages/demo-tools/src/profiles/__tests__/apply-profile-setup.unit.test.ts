import { existsSync, symlinkSync } from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { applyProfileSetup, type ProfileSetup } from '../apply-profile-setup.ts';
import { readSeedMark } from '../seed-mark.ts';

describe(applyProfileSetup, () => {
  it('creates the seed without marking it', () => {
    using tree = createTempTree({});
    const seedDir = tree.resolve('seed');

    expect(applyProfileSetup({ kind: 'seed', markChanged: false, seedDir })).toStrictEqual({ ok: true });

    expect(existsSync(seedDir)).toBe(true);
    expect(readSeedMark(seedDir)).toBeUndefined();
  });

  it('marks the seed changed for a sign-in', () => {
    using tree = createTempTree({});
    const seedDir = tree.resolve('seed');

    applyProfileSetup({ kind: 'seed', markChanged: true, seedDir });

    expect(readSeedMark(seedDir)).toBeDefined();
  });

  it('reports a copy, and nothing when the clone is current', () => {
    using tree = createTempTree({ 'seed/Local State': '{}' });
    const setup: ProfileSetup = { kind: 'clone', cloneDir: tree.resolve('clones/tour'), seedDir: tree.resolve('seed') };

    expect(applyProfileSetup(setup)).toStrictEqual({
      ok: true,
      notice: `copied the seed profile ${tree.resolve('seed')} into ${tree.resolve('clones/tour')}`,
    });
    expect(applyProfileSetup(setup)).toStrictEqual({ ok: true });
  });

  it('passes on a refusal', () => {
    using tree = createTempTree({ 'seed/Local State': '{}' });
    symlinkSync(`host-${process.pid}`, tree.resolve('seed/SingletonLock'));

    const outcome = applyProfileSetup({
      kind: 'clone',
      cloneDir: tree.resolve('clone'),
      seedDir: tree.resolve('seed'),
    });

    expect(outcome).toMatchObject({ ok: false });
  });
});
