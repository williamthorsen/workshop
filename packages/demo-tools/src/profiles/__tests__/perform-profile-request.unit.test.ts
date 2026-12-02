import { existsSync, symlinkSync } from 'node:fs';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { performProfileRequest, type ProfileRequestTarget } from '../perform-profile-request.ts';

const PROFILES = {
  'clones/intro/Local State': '{}',
  'clones/tour/Local State': '{}',
  'seed/Local State': '{}',
};

describe(performProfileRequest, () => {
  describe('path', () => {
    it('lists the seed and each clone', () => {
      using tree = createTempTree(PROFILES);

      expect(performProfileRequest({ action: 'path', target: buildRepositoryTarget(tree) })).toStrictEqual({
        ok: true,
        output: [
          `seed: ${tree.resolve('seed')} (exists: yes)`,
          `clone intro: ${tree.resolve('clones/intro')}`,
          `clone tour: ${tree.resolve('clones/tour')}`,
          '',
        ].join('\n'),
      });
    });

    it('says when no clone exists yet', () => {
      using tree = createTempTree({});

      const outcome = performProfileRequest({ action: 'path', target: buildRepositoryTarget(tree) });

      expect(outcome).toStrictEqual({
        ok: true,
        output: `seed: ${tree.resolve('seed')} (exists: no)\nclones: none yet under ${tree.resolve('clones')}\n`,
      });
    });

    it("prints one demo's clone, and whether it is created", () => {
      using tree = createTempTree(PROFILES);
      const target = (demo: string): ProfileRequestTarget => ({
        kind: 'demo',
        cloneDir: tree.resolve(`clones/${demo}`),
        demo,
      });

      expect(performProfileRequest({ action: 'path', target: target('tour') })).toMatchObject({
        output: `clone tour: ${tree.resolve('clones/tour')}\n`,
      });
      expect(performProfileRequest({ action: 'path', target: target('outro') })).toMatchObject({
        output: `clone outro: ${tree.resolve('clones/outro')} (not created yet)\n`,
      });
    });

    it('names an override as such', () => {
      using tree = createTempTree(PROFILES);

      const outcome = performProfileRequest({
        action: 'path',
        target: { kind: 'override', profileDir: tree.resolve('seed') },
      });

      expect(outcome).toMatchObject({
        output: `profile: ${tree.resolve('seed')} (from AIDEMO_CHROME_PROFILE, exists: yes)\n`,
      });
    });
  });

  describe('reset', () => {
    it('wipes the seed and every clone, and says both', () => {
      using tree = createTempTree(PROFILES);

      const outcome = performProfileRequest({ action: 'reset', target: buildRepositoryTarget(tree) });

      expect(outcome).toMatchObject({ ok: true, output: expect.stringContaining('wiped the seed') });
      expect(existsSync(tree.resolve('clones'))).toBe(false);
      expect(existsSync(tree.resolve('seed/Local State'))).toBe(false);
    });

    it("removes one demo's clone", () => {
      using tree = createTempTree(PROFILES);

      const outcome = performProfileRequest({
        action: 'reset',
        target: { kind: 'demo', cloneDir: tree.resolve('clones/tour'), demo: 'tour' },
      });

      expect(outcome).toStrictEqual({
        ok: true,
        output: `removed the clone ${tree.resolve('clones/tour')}; the next probe or render of tour copies the seed again\n`,
      });
      expect(existsSync(tree.resolve('clones/intro'))).toBe(true);
    });

    it('refuses while a Chrome holds a profile open', () => {
      using tree = createTempTree(PROFILES);
      symlinkSync(`host-${process.pid}`, tree.resolve('seed/SingletonLock'));

      const outcome = performProfileRequest({ action: 'reset', target: buildRepositoryTarget(tree) });

      expect(outcome).toMatchObject({ ok: false });
      expect(existsSync(tree.resolve('clones/tour'))).toBe(true);
    });
  });
});

// region | Helpers

/** Returns the seed and every clone inside `tree`. */
function buildRepositoryTarget(tree: TempTree): ProfileRequestTarget {
  return { kind: 'repository', cloneRoot: tree.resolve('clones'), seedDir: tree.resolve('seed') };
}

// endregion | Helpers
