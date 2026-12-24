import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import { run } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from '../test-utils/createHarness.ts';

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};

describe('set with metadata', () => {
  it('stores the value and every metadata option in the 1Password store', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, stdin: 's3cret\n' });

    const result = await run(
      [
        'set',
        'token',
        '--account',
        'me',
        '--expires',
        '2027-01-15',
        '--issuer',
        'Example Inc.',
        '--renewal-url',
        'https://example.com/tokens',
        '--scope',
        'read:all',
        '--username',
        'AKIAEXAMPLE',
      ],
      harness.effects,
    );

    expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
    expect(harness.secrets.get('vault:work|me|token')).toBe('s3cret');
    expect(harness.state.openedVaults).toStrictEqual(['work']);
    expect(harness.state.metadataWrites).toStrictEqual([
      {
        metadata: {
          expiresOn: '2027-01-15',
          issuer: 'Example Inc.',
          renewalUrl: 'https://example.com/tokens',
          scope: 'read:all',
          username: 'AKIAEXAMPLE',
        },
        query: { account: 'me', service: 'token' },
      },
    ]);
  });

  it('passes only the options that the command names', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, stdin: 's3cret' });

    await run(['set', 'token', '--scope', 'read:all'], harness.effects);

    expect(harness.state.metadataWrites.map(({ metadata }) => metadata)).toStrictEqual([{ scope: 'read:all' }]);
  });

  it('refuses --username on the keychain backend', async () => {
    const harness = createHarness({ promptAnswer: 'typed', tty: true });

    const result = await run(['set', 'token', '--username', 'AKIAEXAMPLE'], harness.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('--username require the 1password backend.');
    expect(harness.secrets.size).toBe(0);
  });

  it('refuses a metadata option on the keychain backend without prompting', async () => {
    const harness = createHarness({ promptAnswer: 'typed', tty: true });

    const result = await run(['set', 'token', '--expires', '2027-01-15'], harness.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(
      'thor-secret: --expires, --issuer, --label, --renewal-url, --scope, --token-label, and --username require the 1password backend. Select it with --backend 1password or in the config.',
    );
    expect(harness.state.prompted).toBe(false);
    expect(harness.secrets.size).toBe(0);
  });

  it.each([
    ['an expiry that is not a date', ['--expires', 'soon'], '--expires accepts a date as YYYY-MM-DD'],
    ['an expiry on a day that does not exist', ['--expires', '2027-02-30'], '--expires accepts a date as YYYY-MM-DD'],
    ['a relative renewal URL', ['--renewal-url', '/tokens'], '--renewal-url accepts an absolute http or https URL'],
    ['a renewal URL that is not http', ['--renewal-url', 'ftp://example.com'], '--renewal-url accepts an absolute'],
    ['a blank issuer', ['--issuer', ' '], '--issuer is empty. Edit the field in the 1Password app to clear it.'],
    ['a blank token label', ['--token-label', ' '], '--token-label is empty.'],
    ['a blank username', ['--username', ' '], '--username is empty. Edit the field in the 1Password app to clear it.'],
    [
      'a token label with a comma',
      ['--token-label', 'a,b'],
      '--token-label accepts a label without a comma, not "a,b".',
    ],
  ])('refuses %s before reading the secret', async (_label, options, message) => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, promptAnswer: 'typed', tty: true });

    const result = await run(['set', 'token', ...options], harness.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(message);
    expect(harness.state.prompted).toBe(false);
  });

  it("records the token's label without adding anything pending revocation", async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, stdin: 's3cret' });

    const result = await run(['set', 'token', '--token-label', 'deploy 2026-12'], harness.effects);

    expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
    expect(harness.state.metadataWrites.map(({ metadata }) => metadata)).toStrictEqual([
      { tokenLabel: 'deploy 2026-12' },
    ]);
  });

  it('stores without metadata through the 1Password store, naming no metadata', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, stdin: 's3cret' });

    await run(['set', 'token'], harness.effects);

    expect(harness.secrets.get('vault:work||token')).toBe('s3cret');
    expect(harness.state.metadataWrites.map(({ metadata }) => metadata)).toStrictEqual([{}]);
  });

  describe('over an item that records a token label', () => {
    const KEY = 'vault:work||token';
    const LABELLED = { stored: { [KEY]: 'old' }, storedMetadata: { [KEY]: { tokenLabel: 'deploy 2026-06' } } };

    it('refuses a value without --token-label before reading it', async () => {
      const harness = createHarness({ ...LABELLED, config: ONEPASSWORD_CONFIG, promptAnswer: 'typed', tty: true });

      const result = await run(['set', 'token', '--expires', '2027-01-15'], harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(
        '"token" records "deploy 2026-06" as its token\'s label; name the token that holds the value with --token-label <label>, which is "deploy 2026-06" when the value is unchanged.',
      );
      expect(harness.state.prompted).toBe(false);
      expect(harness.secrets.get(KEY)).toBe('old');
    });

    it('adds the recorded label to the entries pending revocation when the value names another label', async () => {
      const harness = createHarness({ ...LABELLED, config: ONEPASSWORD_CONFIG, stdin: 'new' });

      const result = await run(['set', 'token', '--token-label', 'deploy 2026-12'], harness.effects);

      expect(result.exitCode).toBe(0);
      expect(harness.state.metadataWrites.map(({ metadata }) => metadata)).toStrictEqual([
        { pendingRevocation: 'deploy 2026-06', tokenLabel: 'deploy 2026-12' },
      ]);
    });

    it('removes a pending label that the value names, restoring its token as the current one', async () => {
      const harness = createHarness({
        config: ONEPASSWORD_CONFIG,
        stdin: 'old',
        stored: { [KEY]: 'new' },
        storedMetadata: { [KEY]: { pendingRevocation: 'deploy 2026-06', tokenLabel: 'deploy 2026-12' } },
      });

      const result = await run(['set', 'token', '--token-label', 'deploy 2026-06'], harness.effects);

      expect(result.exitCode).toBe(0);
      expect(harness.state.metadataWrites.map(({ metadata }) => metadata)).toStrictEqual([
        { pendingRevocation: 'deploy 2026-12', tokenLabel: 'deploy 2026-06' },
      ]);
    });

    it('stores a value that names the recorded label, without adding anything pending revocation', async () => {
      const harness = createHarness({ ...LABELLED, config: ONEPASSWORD_CONFIG, stdin: 'old' });

      const result = await run(['set', 'token', '--token-label', 'deploy 2026-06', '--scope', 'all'], harness.effects);

      expect(result.exitCode).toBe(0);
      expect(harness.state.metadataWrites.map(({ metadata }) => metadata)).toStrictEqual([
        { scope: 'all', tokenLabel: 'deploy 2026-06' },
      ]);
    });
  });

  it('lists the metadata options in the help of set', async () => {
    const result = await run(['set', '--help'], createHarness().effects);

    for (const option of ['--expires', '--issuer', '--renewal-url', '--scope', '--token-label', '--username']) {
      expect(result.stdout).toContain(option);
    }
    expect(result.stdout).toContain('Metadata that the command does not name is kept.');
  });

  it('lists --username in the help of capture', async () => {
    const result = await run(['capture', '--help'], createHarness().effects);

    expect(result.stdout).toContain('--username <value>');
  });
});
