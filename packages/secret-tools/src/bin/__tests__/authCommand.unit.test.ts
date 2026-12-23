import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import { run } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from '../test-utils/createHarness.ts';

const TOKEN_KEY = 'default||thor-secret.1password.service-account-token';
const TOKEN = 'ops_SENTINEL-7f3a';
const VAULT_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};

describe('thor-secret auth', () => {
  describe('set', () => {
    it('stores what arrives on stdin, without one trailing newline, and prints the token nowhere', async () => {
      const harness = createHarness({ stdin: `${TOKEN}\n` });

      const result = await run(['auth', 'set'], harness.effects);

      expect(result).toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: "Stored the service account's token under thor-secret.1password.service-account-token.\n",
      });
      expect(harness.secrets.get(TOKEN_KEY)).toBe(TOKEN);
    });

    it('prompts at a terminal and stores what was typed', async () => {
      const harness = createHarness({ promptAnswer: TOKEN, tty: true });

      expect((await run(['auth', 'set'], harness.effects)).exitCode).toBe(0);
      expect(harness.secrets.get(TOKEN_KEY)).toBe(TOKEN);
    });

    it('stores the token in the default keychain when the config selects 1password', async () => {
      const harness = createHarness({ config: VAULT_CONFIG, stdin: TOKEN });

      await run(['auth', 'set'], harness.effects);

      expect(harness.secrets.keys().toArray()).toStrictEqual([TOKEN_KEY]);
    });

    it('refuses a blank token as a usage error and stores nothing', async () => {
      const harness = createHarness({ stdin: '  \n' });

      const result = await run(['auth', 'set'], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain('The token is blank. Nothing was stored.');
      expect(harness.secrets.size).toBe(0);
    });

    it('reports an unreachable keychain with exit 3 before a token is typed', async () => {
      const harness = createHarness({ failure: 'A keychain store needs macOS. This platform is linux.', tty: true });

      const result = await run(['auth', 'set'], harness.effects);

      expect(result.exitCode).toBe(3);
      expect(harness.state.prompted).toBe(false);
    });
  });

  describe('delete', () => {
    it('removes the stored token', async () => {
      const harness = createHarness({ stored: { [TOKEN_KEY]: TOKEN } });

      const result = await run(['auth', 'delete'], harness.effects);

      expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: "Removed the service account's token.\n" });
      expect(harness.secrets.has(TOKEN_KEY)).toBe(false);
    });

    it('exits 1 printing nothing when a token is not stored', async () => {
      await expect(run(['auth', 'delete'], createHarness().effects)).resolves.toStrictEqual({
        exitCode: 1,
        stderr: '',
        stdout: '',
      });
    });
  });

  describe('status', () => {
    it('exits 1 when neither source has a token, without running op', async () => {
      const harness = createHarness({ config: VAULT_CONFIG });

      const result = await run(['auth', 'status'], harness.effects);

      expect(result).toStrictEqual({
        exitCode: 1,
        stderr: '',
        stdout:
          'A token would not be found: OP_SERVICE_ACCOUNT_TOKEN is not set, and the keychain does not hold thor-secret.1password.service-account-token.\n',
      });
      expect(harness.state.opCalls).toStrictEqual([]);
    });

    it('names the keychain as the source and does not check a vault that the config does not name', async () => {
      const harness = createHarness({ stored: { [TOKEN_KEY]: TOKEN } });

      const result = await run(['auth', 'status'], harness.effects);

      expect(result).toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: `The token would come from the macOS keychain.\n${HARNESS_CONFIG_PATH} does not name a vault, so a vault was not checked.\n`,
      });
      expect(harness.state.opCalls).toStrictEqual([]);
    });

    it('prefers the environment variable to the keychain', async () => {
      const harness = createHarness({ env: { OP_SERVICE_ACCOUNT_TOKEN: 'ops_env' }, stored: { [TOKEN_KEY]: TOKEN } });

      const result = await run(['auth', 'status'], harness.effects);

      expect(result.stdout).toContain('The token would come from the OP_SERVICE_ACCOUNT_TOKEN environment variable.');
    });

    it('treats a blank environment variable as unset', async () => {
      const harness = createHarness({ env: { OP_SERVICE_ACCOUNT_TOKEN: ' ' }, stored: { [TOKEN_KEY]: TOKEN } });

      const result = await run(['auth', 'status'], harness.effects);

      expect(result.stdout).toContain('The token would come from the macOS keychain.');
    });

    it('reports a reachable vault, passing the token to op outside its arguments', async () => {
      const harness = createHarness({ config: VAULT_CONFIG, stored: { [TOKEN_KEY]: TOKEN } });

      const result = await run(['auth', 'status'], harness.effects);

      expect(result).toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: 'The token would come from the macOS keychain.\nThe vault "work" is reachable.\n',
      });
      expect(harness.state.opCalls).toStrictEqual([
        { args: ['vault', 'get', 'work', '--format', 'json'], options: { token: TOKEN } },
      ]);
    });

    it('reports an unreachable vault with exit 3 and the first line of what op reported', async () => {
      const harness = createHarness({
        config: VAULT_CONFIG,
        env: { OP_SERVICE_ACCOUNT_TOKEN: 'ops_env' },
        op: {
          status: 1,
          stderr: '\n[ERROR] 2026/12/23 "work" isn\'t a vault in this account.\nSecond line.\n',
          stdout: '',
        },
      });

      const result = await run(['auth', 'status'], harness.effects);

      expect(result).toStrictEqual({
        exitCode: 3,
        stderr: '',
        stdout:
          'The token would come from the OP_SERVICE_ACCOUNT_TOKEN environment variable.\nThe vault "work" is unreachable: [ERROR] 2026/12/23 "work" isn\'t a vault in this account.\n',
      });
      expect(harness.state.opCalls[0]?.options).toStrictEqual({ token: 'ops_env' });
    });

    it('reports a failed op that wrote nothing with a fixed text', async () => {
      const harness = createHarness({
        config: VAULT_CONFIG,
        op: { status: 1, stderr: '', stdout: '' },
        stored: { [TOKEN_KEY]: TOKEN },
      });

      const result = await run(['auth', 'status'], harness.effects);

      expect(result.exitCode).toBe(3);
      expect(result.stdout).toContain('The vault "work" is unreachable: `op` exited non-zero and reported nothing.');
    });

    it('never prints the token', async () => {
      const harness = createHarness({
        config: VAULT_CONFIG,
        op: { status: 1, stderr: 'denied', stdout: '' },
        stored: { [TOKEN_KEY]: TOKEN },
      });

      const result = await run(['auth', 'status'], harness.effects);

      expect(`${result.stdout}${result.stderr}`).not.toContain(TOKEN);
    });

    it('reads the config that --config names', async () => {
      const harness = createHarness({ stored: { [TOKEN_KEY]: TOKEN } });

      await run(['auth', 'status', '--config', '/etc/other.yaml'], harness.effects);

      expect(harness.state.configPaths).toStrictEqual(['/etc/other.yaml']);
    });

    it('reports a config that cannot be used as a usage error', async () => {
      const harness = createHarness({ config: { ok: false, message: `${HARNESS_CONFIG_PATH}: must be a mapping` } });

      const result = await run(['auth', 'status'], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(`${HARNESS_CONFIG_PATH}: must be a mapping`);
    });
  });

  it('states the actions, the keychain item, and the environment variable in its help', async () => {
    const { stdout } = await run(['auth', '--help'], createHarness().effects);

    expect(stdout).toContain('delete  Remove the stored token');
    expect(stdout).toContain('set     Store a token');
    expect(stdout).toContain('status  Report which source');
    expect(stdout).toContain('thor-secret.1password.service-account-token');
    expect(stdout).toContain('OP_SERVICE_ACCOUNT_TOKEN');
    expect(stdout).toContain('--config');
  });

  it('refuses an action that does not exist', async () => {
    expect((await run(['auth', 'rotate'], createHarness().effects)).exitCode).toBe(2);
  });
});
