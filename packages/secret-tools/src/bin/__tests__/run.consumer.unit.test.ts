import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import { formatConsumerForms } from '../../consumers/parseConsumerAddress.ts';
import { run } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH, type HarnessOptions } from '../test-utils/createHarness.ts';

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};
const GITHUB = 'github:owner/repo/TOKEN';
const VERCEL = 'vercel:team/project/TOKEN';
const KEY = 'vault:work|me|token';

describe('consumer', () => {
  describe('add', () => {
    it('records the consumer and prints nothing', async () => {
      const harness = createOnePasswordHarness({ stored: { [KEY]: 'value' } });

      const result = await run(['consumer', 'add', 'token', GITHUB, '--account', 'me'], harness.effects);

      expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(harness.consumers.get(KEY)).toStrictEqual([GITHUB]);
      expect(harness.state.consumerCalls).toStrictEqual([
        { action: 'add', address: GITHUB, query: { account: 'me', service: 'token' } },
      ]);
    });

    it('accepts the flags before the action', async () => {
      const harness = createOnePasswordHarness({ stored: { [KEY]: 'value' } });

      const result = await run(['consumer', '--account', 'me', 'add', 'token', VERCEL], harness.effects);

      expect(result.exitCode).toBe(0);
      expect(harness.consumers.get(KEY)).toStrictEqual([VERCEL]);
    });

    it('exits 0 without a message for a consumer already recorded', async () => {
      const harness = createOnePasswordHarness({ consumers: { [KEY]: [GITHUB] }, stored: { [KEY]: 'value' } });

      const result = await run(['consumer', 'add', 'token', GITHUB, '-a', 'me'], harness.effects);

      expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(harness.consumers.get(KEY)).toStrictEqual([GITHUB]);
    });

    it.each(['gitlab:owner/repo/TOKEN', 'github:owner/TOKEN', 'typed in the app'])(
      'refuses the address %s with exit 2, naming both forms, before opening the store',
      async (address) => {
        const harness = createOnePasswordHarness({ stored: { [KEY]: 'value' } });

        const result = await run(['consumer', 'add', 'token', address, '-a', 'me'], harness.effects);

        expect(result.exitCode).toBe(2);
        expect(result.stderr).toContain(
          `thor-secret: "${address}" is not a consumer address. A consumer is addressed in one of these forms:\n${formatConsumerForms('  ')}`,
        );
        expect(harness.state.openedVaults).toStrictEqual([]);
      },
    );

    it('exits 1 naming the secret when it is not stored', async () => {
      const harness = createOnePasswordHarness();

      const result = await run(['consumer', 'add', 'token', GITHUB, '-a', 'me'], harness.effects);

      expect(result).toStrictEqual({
        exitCode: 1,
        stderr: 'thor-secret: consumer: The secret "token:me" is not stored.\n',
        stdout: '',
      });
    });
  });

  describe('remove', () => {
    it('removes the consumer and prints nothing', async () => {
      const harness = createOnePasswordHarness({
        consumers: { [KEY]: [GITHUB, VERCEL] },
        stored: { [KEY]: 'value' },
      });

      const result = await run(['consumer', 'remove', 'token', GITHUB, '-a', 'me'], harness.effects);

      expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(harness.consumers.get(KEY)).toStrictEqual([VERCEL]);
    });

    it('removes a recorded consumer whose address matches neither form', async () => {
      const harness = createOnePasswordHarness({
        consumers: { [KEY]: ['typed in the app'] },
        stored: { [KEY]: 'value' },
      });

      const result = await run(['consumer', 'remove', 'token', 'typed in the app', '-a', 'me'], harness.effects);

      expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
      expect(harness.consumers.get(KEY)).toStrictEqual([]);
    });

    it.each([VERCEL, 'not an address'])('exits 1 naming %s when the secret does not have it', async (address) => {
      const harness = createOnePasswordHarness({ consumers: { [KEY]: [GITHUB] }, stored: { [KEY]: 'value' } });

      const result = await run(['consumer', 'remove', 'token', address, '-a', 'me'], harness.effects);

      expect(result).toStrictEqual({
        exitCode: 1,
        stderr: `thor-secret: consumer: "${address}" is not a consumer of "token:me".\n`,
        stdout: '',
      });
      expect(harness.consumers.get(KEY)).toStrictEqual([GITHUB]);
    });

    it('exits 1 naming the secret when it is not stored', async () => {
      const harness = createOnePasswordHarness();

      const result = await run(['consumer', 'remove', 'token', GITHUB], harness.effects);

      expect(result).toStrictEqual({
        exitCode: 1,
        stderr: 'thor-secret: consumer: The secret "token" is not stored.\n',
        stdout: '',
      });
    });
  });

  it.each(['add', 'remove'])(
    '%s reports that it requires the 1password backend on the keychain backend',
    async (action) => {
      const harness = createHarness();

      const result = await run(['consumer', action, 'token', GITHUB], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(
        'thor-secret: `consumer` requires the 1password backend. Select it with --backend 1password or in the config.',
      );
      expect(harness.state.openedVaults).toStrictEqual([]);
    },
  );

  it('refuses an action other than add or remove', async () => {
    const result = await run(['consumer', 'list', 'token', GITHUB], createOnePasswordHarness().effects);

    expect(result.exitCode).toBe(2);
  });

  it('refuses a service with a colon', async () => {
    const harness = createOnePasswordHarness();

    const result = await run(['consumer', 'add', 'token:me', GITHUB], harness.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('The service name "token:me" contains a colon.');
    expect(harness.state.consumerCalls).toStrictEqual([]);
  });

  it('exits 3 when the vault cannot be reached', async () => {
    const harness = createOnePasswordHarness({ failure: '1Password: Too many requests.' });

    const result = await run(['consumer', 'add', 'token', GITHUB], harness.effects);

    expect(result).toStrictEqual({ exitCode: 3, stderr: 'thor-secret: 1Password: Too many requests.\n', stdout: '' });
  });

  it('states the address forms and the request cost in its help', async () => {
    const result = await run(['consumer', '--help'], createHarness().effects);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(formatConsumerForms('  '));
    expect(result.stdout).toContain('`remove` takes the address as `list` shows it');
    expect(result.stdout).toContain('makes 7 requests to 1Password');
  });
});

// region | Helpers

/** Creates a harness whose config selects the 1password backend over the vault `work`. */
function createOnePasswordHarness(options: HarnessOptions = {}): ReturnType<typeof createHarness> {
  return createHarness({ config: ONEPASSWORD_CONFIG, ...options });
}

// endregion | Helpers
