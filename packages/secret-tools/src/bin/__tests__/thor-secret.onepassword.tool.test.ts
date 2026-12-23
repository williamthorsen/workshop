import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  FAKE_OP_CREDENTIAL,
  FAKE_OP_ITEM_ID,
  type InstalledFakeOp,
  installFakeOp,
} from '../../test-utils/installFakeOp.ts';

const ENTRY_POINT = path.join(import.meta.dirname, '../thor-secret.ts');

const SENTINEL = 'SENTINEL-7f3a';
const TOKEN = 'ops_wiring-test-token';

describe('thor-secret on the 1password backend', () => {
  it('prints the credential that op returns, passing the token in the environment and not in an argument', () => {
    using op = installFakeOp();

    const result = runCli(op, ['get', 'example-service', '--account', 'example-account']);

    expect(result).toStrictEqual({ status: 0, stderr: '', stdout: `${FAKE_OP_CREDENTIAL}\n` });
    expect(op.readCalls()).toStrictEqual([
      {
        args: ['item', 'list', '--vault', 'wiring', '--format', 'json'],
        hasConnectVariables: false,
        stdin: '',
        token: TOKEN,
      },
      {
        args: ['item', 'get', FAKE_OP_ITEM_ID, '--vault', 'wiring', '--format', 'json', '--reveal'],
        hasConnectVariables: false,
        stdin: '',
        token: TOKEN,
      },
    ]);
  });

  it('reports through the exit status whether an item is stored', () => {
    using op = installFakeOp();

    expect(runCli(op, ['has', 'example-service', '--account', 'example-account']).status).toBe(0);
    expect(runCli(op, ['has', 'absent-service']).status).toBe(1);
  });

  it('creates an item with the value on stdin and in no argument', () => {
    using op = installFakeOp();

    const result = runCli(op, ['set', 'new-service'], { input: `${SENTINEL}\n` });

    expect(result).toStrictEqual({ status: 0, stderr: '', stdout: '' });
    const create = op.readCalls().at(-1);
    expect(create?.args).toStrictEqual(['item', 'create', '--vault', 'wiring', '--format', 'json', '-']);
    expect(create?.stdin).toContain(`"value":"${SENTINEL}"`);
    expect(JSON.stringify(op.readCalls().map(({ args }) => args))).not.toContain(SENTINEL);
  });

  it('edits an existing item with its whole JSON on stdin', () => {
    using op = installFakeOp();

    const result = runCli(op, ['set', 'example-service', '--account', 'example-account'], { input: SENTINEL });

    expect(result.status).toBe(0);
    const edit = op.readCalls().at(-1);
    expect(edit?.args).toStrictEqual(['item', 'edit', FAKE_OP_ITEM_ID, '--vault', 'wiring', '--format', 'json']);
    expect(edit?.stdin).toContain(`"value":"${SENTINEL}"`);
    expect(edit?.stdin).toContain('"probe-tag"');
    expect(edit?.stdin).not.toContain(FAKE_OP_CREDENTIAL);
  });

  it('deletes an item by its ID', () => {
    using op = installFakeOp();

    expect(runCli(op, ['delete', 'example-service', '--account', 'example-account']).status).toBe(0);
    expect(op.readCalls().at(-1)?.args).toStrictEqual(['item', 'delete', FAKE_OP_ITEM_ID, '--vault', 'wiring']);
  });

  it('sets the credential in the environment of the command that run starts', () => {
    using op = installFakeOp();

    const result = runCli(op, [
      'run',
      '--env',
      'CREDENTIAL=example-service:example-account',
      '--',
      process.execPath,
      '--eval',
      'process.stdout.write(process.env.CREDENTIAL)',
    ]);

    expect(result).toStrictEqual({ status: 0, stderr: '', stdout: FAKE_OP_CREDENTIAL });
  });

  it('exits 3 with the first line that op reported when op fails', () => {
    using op = installFakeOp({ failingCommand: 'item list' });

    const result = runCli(op, ['get', 'example-service']);

    expect(result).toStrictEqual({ status: 3, stderr: 'thor-secret: 1Password: Too many requests.\n', stdout: '' });
  });

  it('exits 3 when op is not installed', () => {
    using op = installFakeOp();

    const result = runCli(op, ['get', 'example-service'], { pathDir: op.tree.dir });

    expect(result.status).toBe(3);
    expect(result.stderr).toContain('The 1Password CLI (`op`) is not on PATH.');
    expect(op.readCalls()).toStrictEqual([]);
  });

  it('reports a reachable vault through auth status', () => {
    using op = installFakeOp();

    const result = runCli(op, ['auth', 'status']);

    expect(result).toStrictEqual({
      status: 0,
      stderr: '',
      stdout:
        'The token would come from the OP_SERVICE_ACCOUNT_TOKEN environment variable.\nThe vault "wiring" is reachable.\n',
    });
  });
});

// region | Helpers

/**
 * Runs the CLI from its TypeScript entry point, whose types node strips, with a config that selects the 1Password
 * backend, the token in the environment, a `PATH` that holds the fake `op` alone, and the fake's tree as its home
 * directory, so that nothing of the developer's account is read. The Connect variables are set, so that a call
 * logged without them shows that `runOp` removed them.
 */
function runCli(
  op: InstalledFakeOp,
  args: string[],
  options: { input?: string; pathDir?: string } = {},
): { status: number | null; stderr: string; stdout: string } {
  // Name the config before the operands, since `run` passes everything after `--` to its command.
  const [command = '', ...rest] = args;
  const configPath = op.tree.write('config.yaml', 'backend: 1password\n1password:\n  vault: wiring\n');
  const { status, stderr, stdout } = spawnSync(
    process.execPath,
    [ENTRY_POINT, command, '--config', configPath, ...rest],
    {
      encoding: 'utf8',
      env: {
        ...op.env,
        HOME: op.tree.dir,
        OP_CONNECT_HOST: 'https://connect.example.com',
        OP_CONNECT_TOKEN: 'connect-token',
        OP_SERVICE_ACCOUNT_TOKEN: TOKEN,
        PATH: options.pathDir ?? op.binDir,
      },
      input: options.input ?? '',
    },
  );

  return { status, stderr, stdout };
}

// endregion | Helpers
