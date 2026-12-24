import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import type { SecretRecord } from '../../onepassword/createOnePasswordStore.ts';
import { run } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from '../test-utils/createHarness.ts';

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};

const RECORDS: SecretRecord[] = [
  { consumers: [], metadata: { expiresOn: '2027-03-01' }, title: 'later' },
  { consumers: [], metadata: { expiresOn: '2027-01-15', issuer: 'Example Inc.' }, title: 'soon:me' },
];

describe('list', () => {
  it('prints each secret with its expiry and days left, soonest first', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, vaultRecords: RECORDS });

    const result = await run(['list'], harness.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: ['SECRET   EXPIRES     DAYS LEFT', 'soon:me  2027-01-15  5', 'later    2027-03-01  50', ''].join('\n'),
    });
    expect(harness.state.openedVaults).toStrictEqual(['work']);
  });

  it('prints the same entries as JSON under --json', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, vaultRecords: RECORDS });

    const result = await run(['list', '--json'], harness.effects);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      secrets: [
        {
          address: 'soon:me',
          service: 'soon',
          account: 'me',
          expiresOn: '2027-01-15',
          daysLeft: 5,
          issuer: 'Example Inc.',
          renewalUrl: null,
          scope: null,
          tokenLabel: null,
          consumers: [],
        },
        {
          address: 'later',
          service: 'later',
          account: null,
          expiresOn: '2027-03-01',
          daysLeft: 50,
          issuer: null,
          renewalUrl: null,
          scope: null,
          tokenLabel: null,
          consumers: [],
        },
      ],
    });
  });

  it('prints each consumer with its last push and whether it is behind, in the text and the JSON', async () => {
    const records: SecretRecord[] = [
      {
        consumers: [{ address: 'github:owner/repo/TOKEN', behind: false, pushedAt: '2026-12-23T12:00:00Z' }],
        metadata: {},
        title: 'token',
      },
    ];
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, vaultRecords: records });

    const text = await run(['list'], harness.effects);
    const json = await run(['list', '--json'], harness.effects);

    expect(text.stdout).toBe(
      ['SECRET  EXPIRES  DAYS LEFT', 'token   -        -', '  github:owner/repo/TOKEN  2026-12-23T12:00:00Z', ''].join(
        '\n',
      ),
    );
    expect(JSON.parse(json.stdout)).toMatchObject({
      secrets: [
        { consumers: [{ address: 'github:owner/repo/TOKEN', pushedAt: '2026-12-23T12:00:00Z', behind: false }] },
      ],
    });
  });

  it('narrows the text and the JSON to --expiring', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, vaultRecords: RECORDS });

    const text = await run(['list', '--expiring', '7'], harness.effects);
    const json = await run(['list', '--expiring', '7', '--json'], harness.effects);

    expect(text.stdout).not.toContain('later');
    expect(JSON.parse(json.stdout)).toMatchObject({ secrets: [{ address: 'soon:me' }] });
  });

  it.each(['-1', '1.5', 'soon'])('refuses --expiring %s, naming the accepted form', async (value) => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG });

    const result = await run(['list', `--expiring=${value}`], harness.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(`--expiring accepts a whole number of days, such as 30, not "${value}".`);
  });

  it('reports that it requires the 1password backend on the keychain backend', async () => {
    const harness = createHarness();

    const result = await run(['list'], harness.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(
      'thor-secret: `list` requires the 1password backend. Select it with --backend 1password or in the config.',
    );
    expect(harness.state.openedVaults).toStrictEqual([]);
  });

  it('exits 3 when the vault cannot be reached', async () => {
    const harness = createHarness({ config: ONEPASSWORD_CONFIG, failure: '1Password: Too many requests.' });

    const result = await run(['list'], harness.effects);

    expect(result).toStrictEqual({ exitCode: 3, stderr: 'thor-secret: 1Password: Too many requests.\n', stdout: '' });
  });
});
