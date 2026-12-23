import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import { run } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from '../test-utils/createHarness.ts';

const KEYCHAIN = '/tmp/project.keychain-db';
const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};

describe('backend selection', () => {
  it('acts on the vault of the backend that the config names', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, stored: { 'vault:work|me|token': 'remote' } });

    const result = await run(['get', 'token', '--account', 'me'], harness.effects);

    expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: 'remote\n' });
  });

  it('lets --backend override the config for one command', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, stored: { 'default||token': 'local' } });

    const result = await run(['get', 'token', '--backend', 'keychain'], harness.effects);

    expect(result.stdout).toBe('local\n');
  });

  it('selects 1password through --backend when the config names a vault beside the keychain', async () => {
    const harness = createHarness({
      config: { ok: true, config: { backend: 'keychain', leadDays: 14, vault: 'work' }, path: HARNESS_CONFIG_PATH },
      stdin: 's3cret',
    });

    expect((await run(['set', 'token', '--backend', '1password'], harness.effects)).exitCode).toBe(0);
    expect(harness.secrets.get('vault:work||token')).toBe('s3cret');
  });

  it.each(['delete', 'get', 'has', 'set'])('reads the config that --config names for %s', async (command) => {
    const harness = createHarness({ stdin: 's3cret' });

    await run([command, 'token', '--config', '/etc/other.yaml'], harness.effects);

    expect(harness.state.configPaths).toStrictEqual(['/etc/other.yaml']);
  });

  it('reads the default config when --config is absent', async () => {
    const harness = createHarness();

    await run(['has', 'token'], harness.effects);

    expect(harness.state.configPaths).toStrictEqual([undefined]);
  });

  it('reads every --env of run from the selected vault', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, stored: { 'vault:work|me|token': 'remote' } });

    const result = await run(['run', '--env', 'TOKEN=token:me', '--', 'true'], harness.effects);

    expect(result.exitCode).toBe(0);
    expect(harness.state.childCalls[0]?.variables).toStrictEqual({ TOKEN: 'remote' });
  });

  it('leaves the config unread by a run that names only producers', async () => {
    const harness = createHarness({
      config: { ok: false, message: `${HARNESS_CONFIG_PATH}: must be a mapping` },
      producers: { 'make-token': { exitCode: 0, stdout: 'made' } },
    });

    const result = await run(['run', '--env-from', 'TOKEN=make-token', '--', 'true'], harness.effects);

    expect(result.exitCode).toBe(0);
    expect(harness.state.configPaths).toStrictEqual([]);
  });

  describe('usage errors', () => {
    it('reports a config that cannot be used, naming the file', async () => {
      const harness = createHarness({ config: { ok: false, message: `${HARNESS_CONFIG_PATH}: must be a mapping` } });

      const result = await run(['get', 'token'], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(`${HARNESS_CONFIG_PATH}: must be a mapping`);
    });

    it('refuses --backend 1password when the config does not set a vault, naming the file', async () => {
      const result = await run(['get', 'token', '--backend', '1password'], createHarness().effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(`requires 1password.vault, which ${HARNESS_CONFIG_PATH} does not set`);
    });

    it('refuses --keychain with the 1password backend', async () => {
      const harness = createHarness({ config: ONEPASSWORD_CONFIG });

      const result = await run(['get', 'token', '--keychain', KEYCHAIN], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain('--keychain names a keychain to act on');
    });

    it('refuses --keychain with the 1password backend for run', async () => {
      const harness = createHarness({ config: ONEPASSWORD_CONFIG });

      const result = await run(['run', '--env', 'TOKEN=token', '--keychain', KEYCHAIN, '--', 'true'], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(harness.state.childCalls).toStrictEqual([]);
    });

    it('refuses a backend that does not exist, listing the backends', async () => {
      const result = await run(['get', 'token', '--backend', 'bitwarden'], createHarness().effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain('1password');
      expect(result.stderr).toContain('keychain');
    });

    it('refuses a service name with a colon on the 1password backend, stating why', async () => {
      const harness = createHarness({ config: ONEPASSWORD_CONFIG, stdin: 's3cret' });

      const result = await run(['set', 'a:b'], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain('the title would not identify one service and account');
      expect(harness.secrets.size).toBe(0);
    });

    it('accepts a service name with a colon on the keychain backend', async () => {
      const harness = createHarness({ stored: { 'default||a:b': 's3cret' } });

      expect((await run(['has', 'a:b'], harness.effects)).exitCode).toBe(0);
    });

    it('accepts an account with a colon on the 1password backend', async () => {
      const harness = createHarness({ config: ONEPASSWORD_CONFIG, stored: { 'vault:work|a:b|token': 's3cret' } });

      expect((await run(['has', 'token', '--account', 'a:b'], harness.effects)).exitCode).toBe(0);
    });
  });
});
