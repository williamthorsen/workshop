import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { canCreateKeychain, createTempKeychain } from '../../test-utils/createTempKeychain.ts';

const ENTRY_POINT = path.join(import.meta.dirname, '../thor-secret.ts');

const SENTINEL = 'SENTINEL-7f3a';

const SERVICE = 'thor-secret-run-test';

describe('thor-secret run', () => {
  it('passes a produced value to the command, whose output and status pass through', () => {
    const result = runCli(
      ['--env-from', `A=printf '%s\\n' ${SENTINEL}`, '--', 'sh', '-c', 'printf "out:%s" "$A"; printf err >&2; exit 4'],
      { input: '' },
    );

    expect(result).toStrictEqual({ status: 4, stderr: 'err', stdout: `out:${SENTINEL}` });
  });

  it('leaves its stdin to the command', () => {
    const result = runCli(['--env-from', 'A=printf x', '--', 'cat'], { input: 'piped' });

    expect(result.stdout).toBe('piped');
  });

  it('stops before the command when a producer fails, printing none of its output', () => {
    const result = runCli(
      ['--env-from', `A=echo ${SENTINEL}; echo ${SENTINEL} >&2; exit 1`, '--', 'sh', '-c', 'echo started'],
      { input: '' },
    );

    expect(result).toStrictEqual({ status: 125, stderr: 'thor-secret: run: A: The producer exited 1.\n', stdout: '' });
  });

  it('exits 127 when the command is not found', () => {
    const result = runCli(['--env-from', 'A=printf x', '--', 'thor-secret-absent-command'], { input: '' });

    expect(result.status).toBe(127);
    expect(result.stderr).toBe('thor-secret: run: thor-secret-absent-command: command not found\n');
  });

  it('exits 128 plus the signal number when the command is killed by a signal', () => {
    const result = runCli(['--env-from', 'A=printf x', '--', 'sh', '-c', 'kill -TERM $$'], { input: '' });

    expect(result.status).toBe(143);
  });

  it('forwards SIGTERM to the command and exits with the status that the command chooses', async () => {
    using home = createTempTree({});
    const cli = spawn(
      process.execPath,
      [
        ENTRY_POINT,
        'run',
        '--env-from',
        'A=printf x',
        '--',
        'sh',
        '-c',
        'trap "exit 9" TERM; echo ready; while :; do sleep 0.1; done',
      ],
      // Put thor-secret and its command in a group of their own, so that cleanup can end both.
      { detached: true, env: { ...process.env, HOME: home.dir }, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const exited = once(cli, 'exit');

    try {
      // Wait until the command has installed its trap before signalling thor-secret.
      await new Promise<void>((resolve) => {
        cli.stdout.on('data', (chunk: Buffer) => {
          if (chunk.toString('utf8').includes('ready')) resolve();
        });
      });
      cli.kill('SIGTERM');

      await expect(exited).resolves.toStrictEqual([9, null]);
    } finally {
      // End a command that outlived thor-secret because the signal was not forwarded.
      killProcessGroup(cli.pid);
    }
  });

  it.skipIf(!canCreateKeychain)('passes a keychain secret to the command', () => {
    using keychain = createTempKeychain();
    const stored = spawnCli(['set', SERVICE, '--keychain', keychain.path], { input: SENTINEL });
    expect(stored.status).toBe(0);

    const result = runCli(
      ['--keychain', keychain.path, '--env', `A=${SERVICE}`, '--', 'sh', '-c', 'test "$A" = "$EXPECTED"'],
      { env: { EXPECTED: SENTINEL }, input: '' },
    );

    expect(result).toStrictEqual({ status: 0, stderr: '', stdout: '' });
  });
});

// region | Helpers

/** Kills every process in the group that a detached child leads, ignoring a group that has already ended. */
function killProcessGroup(leaderPid: number | undefined): void {
  if (leaderPid === undefined) return;
  try {
    process.kill(-leaderPid, 'SIGKILL');
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ESRCH')) throw error;
  }
}

/** Runs `thor-secret run` from its TypeScript entry point, whose types node strips. */
function runCli(
  args: string[],
  options: { env?: Record<string, string>; input: string },
): { status: number | null; stderr: string; stdout: string } {
  return spawnCli(['run', ...args], options);
}

/**
 * Runs the CLI from its TypeScript entry point under a home directory of its own, so that the user config of the
 * developer's account does not select its backend.
 */
function spawnCli(
  args: string[],
  options: { env?: Record<string, string>; input: string },
): { status: number | null; stderr: string; stdout: string } {
  using home = createTempTree({});
  const { status, stderr, stdout } = spawnSync(process.execPath, [ENTRY_POINT, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...options.env, HOME: home.dir },
    input: options.input,
  });

  return { status, stderr, stdout };
}

// endregion | Helpers
