import { describe, expect, it } from 'vitest';

import { run, type RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers as runCli } from '../test-utils/runWithBuffers.ts';

const VERSION = '9.9.9';

const EFFECTS: RunEffects = {
  cwd: () => {
    throw new Error('Unexpected cwd call');
  },
  now: () => new Date('2026-01-01T00:00:00Z'),
  readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
  resolveVersion: () => VERSION,
};

describe(run, () => {
  it.each([['--help'], ['-h']])('prints the root help with the exit codes on %o', async (flag) => {
    const { exitCode, stderr, stdout } = await runWithBuffers([flag]);

    expect(exitCode).toBe(0);
    expect(stderr).toBe('');
    expect(stdout).toContain('Usage: memex [options] <command>');
    expect(stdout).toContain('check');
    expect(stdout).toContain('new');
    expect(stdout).toContain('Exit codes:');
  });

  it('prints the root help when given no arguments', async () => {
    await expect(runWithBuffers([])).resolves.toStrictEqual(await runWithBuffers(['--help']));
  });

  it.each([['--version'], ['-V']])('prints the resolved version on %o', async (flag) => {
    await expect(runWithBuffers([flag])).resolves.toStrictEqual({ exitCode: 0, stderr: '', stdout: `${VERSION}\n` });
  });

  it('prints the help of check, with its flags, without reading the working directory', async () => {
    const { exitCode, stdout } = await runWithBuffers(['check', '--help']);

    expect(exitCode).toBe(0);
    expect(stdout).toContain('Usage: memex check');
    for (const flag of ['--json', '--staged', '--tree']) expect(stdout).toContain(flag);
  });

  it('prints the help of new, with its flags, without reading the working directory or stdin', async () => {
    const { exitCode, stdout } = await runWithBuffers(['new', '--help']);

    expect(exitCode).toBe(0);
    expect(stdout).toContain('Usage: memex new');
    for (const flag of ['--dir', '--from', '--json', '--kind', '--slug', '--title']) expect(stdout).toContain(flag);
  });

  it('rejects an unknown command as a usage error', async () => {
    const { exitCode, stderr, stdout } = await runWithBuffers(['chek']);

    expect(exitCode).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^memex: /);
  });
});

// region | Helpers

/** Runs the CLI with effects that refuse every read of the process. */
function runWithBuffers(args: readonly string[]): Promise<BufferedRun> {
  return runCli(args, EFFECTS);
}

// endregion | Helpers
