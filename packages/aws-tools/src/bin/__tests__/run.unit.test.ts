import { createTextBuffer } from '@williamthorsen/toolbelt.cli/candidate';
import { describe, expect, it } from 'vitest';

import { run, type RunEffects } from '../run.ts';
import { createProvisionWorld } from '../test-utils/createProvisionWorld.ts';

const VERSION = '9.9.9';

const EFFECTS: RunEffects = { ...createProvisionWorld().effects, resolveVersion: () => VERSION };

describe(run, () => {
  describe('help and version', () => {
    it.each([['--help'], ['-h']])('prints the root help on %o', async (flag) => {
      const { exitCode, stderr, stdout } = await runWithBuffers([flag]);

      expect(exitCode).toBe(0);
      expect(stderr).toBe('');
      expect(stdout).toContain('Usage: thor-aws [options] <command>');
      expect(stdout).toContain('ses');
      expect(stdout).toContain('Exit codes:');
    });

    it('prints the root help when given no arguments', async () => {
      const bare = await runWithBuffers([]);

      expect(bare).toStrictEqual(await runWithBuffers(['--help']));
      expect(bare.exitCode).toBe(0);
    });

    it.each([['--version'], ['-V']])('prints the resolved version on %o', async (flag) => {
      await expect(runWithBuffers([flag])).resolves.toStrictEqual({ exitCode: 0, stderr: '', stdout: `${VERSION}\n` });
    });

    it('reports a failure to resolve the version as a usage error', async () => {
      const failing: RunEffects = {
        ...EFFECTS,
        resolveVersion: () => {
          throw new Error('The manifest declares no version.');
        },
      };

      await expect(runWithBuffers(['--version'], failing)).resolves.toStrictEqual({
        exitCode: 2,
        stderr: "thor-aws: The manifest declares no version.\nTry 'thor-aws --help'.\n",
        stdout: '',
      });
    });
  });

  describe('given a bad invocation', () => {
    it.each([
      { args: ['publish'], expected: 'thor-aws: Unknown command: publish' },
      { args: ['--bogus'], expected: 'thor-aws: Unknown option: --bogus' },
    ])('exits 2, pointing at the help: $args', async ({ args, expected }) => {
      const { exitCode, stderr, stdout } = await runWithBuffers(args);

      expect(exitCode).toBe(2);
      expect(stdout).toBe('');
      expect(stderr).toContain(expected);
      expect(stderr).toContain("Try 'thor-aws --help'.");
    });
  });
});

// region | Helpers

/** Runs the CLI against text buffers, returning what each received and the exit code. */
async function runWithBuffers(
  args: readonly string[],
  effects: RunEffects = EFFECTS,
): Promise<{ exitCode: number; stderr: string; stdout: string }> {
  const stderr = createTextBuffer();
  const stdout = createTextBuffer();
  const exitCode = await run(args, effects, { stderr, stdout });

  return { exitCode, stderr: stderr.text, stdout: stdout.text };
}

// endregion | Helpers
