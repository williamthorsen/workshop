import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { run } from '../run.ts';
import { buildAsdfEffects, VERSION } from '../test-utils/buildAsdfEffects.ts';
import { buildThorNodeEffects } from '../test-utils/buildThorNodeEffects.ts';
import { runWithBuffers } from '../test-utils/runWithBuffers.ts';
import type { ThorNodeEffects } from '../thor-node-effects.ts';

const BUG = new Error('bug');

describe(run, () => {
  describe('help and version', () => {
    it.each([['--help'], ['-h']])('prints the root help on %o', async (flag) => {
      const { exitCode, stdout } = await runWithBuffers([flag], buildThorNodeEffects());

      expect(exitCode).toBe(0);
      expect(stdout).toContain('Usage: thor-node [options] <command>');
      expect(stdout).toContain('Exit codes:');
      expect(stdout).toContain('asdf-shims');
      expect(stdout).toContain('pnpm');
      expect(stdout).toContain('rm-modules');
      expect(stdout).not.toContain('prune');
    });

    it('prints the rm-modules help with its flags, protect-list, lockfiles, and exit codes', async () => {
      const { exitCode, stdout } = await runWithBuffers(['rm-modules', '--help'], buildThorNodeEffects());

      expect(exitCode).toBe(0);
      expect(stdout).toContain('Usage: thor-node rm-modules');
      for (const flag of ['--active-days', '--dry-run', '--protect-list', '--with-lockfile']) {
        expect(stdout).toContain(flag);
      }
      for (const removed of ['prune-modules', '--root', '--apply', '--no-confirm', '--no-active-guard']) {
        expect(stdout).not.toContain(removed);
      }
      expect(stdout).toContain('tracked by git is always kept');
      expect(stdout).toContain('bun.lockb');
      expect(stdout).toContain('It exits 0 when it completes');
    });

    it.each([['--help'], ['-h']])('prints the pnpm help on %o', async (flag) => {
      const { exitCode, stdout } = await runWithBuffers(['pnpm', flag], buildThorNodeEffects());

      expect(exitCode).toBe(0);
      expect(stdout).toContain('Usage: thor-node pnpm');
      expect(stdout).toContain('may download');
    });

    it.each([['--help'], ['-h']])('prints the subcommand help on %o', async (flag) => {
      const { exitCode, stdout } = await runWithBuffers(['asdf-shims', flag], buildThorNodeEffects());

      expect(exitCode).toBe(0);
      expect(stdout).toContain('Usage: thor-node asdf-shims');
      expect(stdout.match(/^Options:$/gm)).toHaveLength(1);
      expect(stdout).toContain('asdf reshim nodejs');
    });

    it.each([['asdf-shims'], ['pnpm'], ['rm-modules']])(
      'documents --json and its fields in the %s help',
      async (command) => {
        const { stdout } = await runWithBuffers([command, '--help'], buildThorNodeEffects());

        expect(stdout).toContain('--json');
        expect(stdout).toContain('--json prints one document with outcome');
      },
    );

    it.each([['--version'], ['-V']])('prints the version on %o', async (flag) => {
      await expect(
        runWithBuffers([flag], buildThorNodeEffects({ resolveVersion: () => VERSION })),
      ).resolves.toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: `${VERSION}\n`,
      });
    });

    it('leaves a failure to resolve the version to the crash handler', async () => {
      const failure = new Error('The manifest declares no version.');
      const effects: ThorNodeEffects = {
        ...buildThorNodeEffects(),
        resolveVersion: () => {
          throw failure;
        },
      };

      await expect(runWithBuffers(['--version'], effects)).rejects.toBe(failure);
    });
  });

  describe('usage errors', () => {
    it('suggests the closest command for a near miss', async () => {
      expect((await runWithBuffers(['pnmp'], buildThorNodeEffects())).stderr).toContain("Did you mean 'pnpm'?");
    });

    it.each([
      [[], 'thor-node: A command is required.'],
      [['frobnicate'], 'thor-node: Unknown command: frobnicate'],
      [['prune-modules'], 'thor-node: Unknown command: prune-modules'],
      [['--frobnicate'], 'thor-node: Unknown option: --frobnicate'],
    ])('exits 2 pointing at the root help: %o', async (args, message) => {
      await expect(runWithBuffers(args, buildThorNodeEffects())).resolves.toStrictEqual({
        exitCode: 2,
        stderr: `${message}\nTry 'thor-node --help'.\n`,
        stdout: '',
      });
    });
  });

  describe('given an unanticipated error', () => {
    it.each([
      [['asdf-shims'], { listStrandedShims: throwBug }],
      [['pnpm'], { findPin: throwBug }],
    ])('lets it propagate from %o', async (args, override) => {
      const effects: ThorNodeEffects = { ...buildAsdfEffects(), ...override };

      await expect(runWithBuffers(args, effects)).rejects.toBe(BUG);
    });

    it('lets it propagate from rm-modules', async () => {
      using tree = createTempTree({ 'project/node_modules/pkg/index.js': '' });
      const effects = buildThorNodeEffects({ cwd: tree.resolve('project'), findTrackedFiles: throwBug });

      await expect(runWithBuffers(['rm-modules'], effects)).rejects.toBe(BUG);
    });
  });
});

// region | Helpers

/** Throws the shared unanticipated error, standing in for a bug in a command. */
function throwBug(): never {
  throw BUG;
}

// endregion | Helpers
