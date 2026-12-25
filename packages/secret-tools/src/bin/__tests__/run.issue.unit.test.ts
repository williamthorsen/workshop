import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import { createOnePasswordStore } from '../../onepassword/createOnePasswordStore.ts';
import { createFakeItem, createFakeOp, type FakeOp } from '../../onepassword/test-utils/createFakeOp.ts';
import { run, type RunEffects } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from '../test-utils/createHarness.ts';

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};
const SES_SETTINGS = [
  '--setting',
  'profile=admin',
  '--setting',
  'user=app-ses',
  '--setting',
  'region=ca-central-1',
  '--setting',
  'from=sign-in@example.com',
];

describe('issue', () => {
  it('documents the command and its issuers', async () => {
    const result = await run(['issue', '--help'], createWorld().effects);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Create the first value of a secret that is not stored');
    expect(result.stdout).toContain('--setting <name=value>');
    expect(result.stdout).toContain('thor-aws ses provision-sender');
  });

  it('is listed in the program help', async () => {
    const result = await run(['--help'], createWorld().effects);

    expect(result.stdout).toMatch(/issue\s+Create a secret's first value through its issuer's API and store it/);
  });

  it.each([
    ['without --issuer', ['issue', 'ses-key'], '`issue` requires --issuer <name>.'],
    ['a setting without =', ['issue', 'ses-key', '--issuer', 'AWS SES', '--setting', 'profile'], "'profile'"],
    ['a setting without a name', ['issue', 'ses-key', '--issuer', 'AWS SES', '--setting', '=admin'], "'=admin'"],
    ['a setting without a value', ['issue', 'ses-key', '--issuer', 'AWS SES', '--setting', 'profile='], "'profile='"],
    [
      'a setting given twice',
      ['issue', 'ses-key', '--issuer', 'AWS SES', '--setting', 'user=a', '--setting', 'user=b'],
      '--setting names user twice.',
    ],
    [
      'the keychain backend',
      ['issue', 'ses-key', '--issuer', 'AWS SES', '--backend', 'keychain'],
      '`issue` requires the 1password backend',
    ],
  ])('refuses %s as a usage error', async (_case, args, message) => {
    const world = createWorld();

    const result = await run(args, world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(message);
    expect(world.op.calls).toStrictEqual([]);
  });

  it('refuses a secret that is already stored, naming rotate', async () => {
    const world = createWorld({ stored: true });

    const result = await run(['issue', 'ses-key', '--issuer', 'AWS SES', ...SES_SETTINGS], world.effects);

    expect(result).toStrictEqual({
      exitCode: 1,
      stderr:
        'thor-secret: issue: The secret "ses-key" is already stored; replace its value with thor-secret rotate ses-key\n',
      stdout: '',
    });
  });

  it('refuses an issuer whose route cannot issue a first value', async () => {
    const result = await run(['issue', 'deploy-token', '--issuer', 'Vercel'], createWorld().effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Vercel does not have a route that issues a first value');
  });

  it('names each missing SES setting and creates nothing', async () => {
    const world = createWorld();

    const result = await run(['issue', 'ses-key', '--issuer', 'AWS SES', '--setting', 'profile=admin'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 1,
      stderr: '',
      stdout:
        'issue stopped at read-settings: "ses-key" lacks the settings user, region, from; pass each with --setting <name>=<value>\n',
    });
    expectNothingCreated(world.op);
  });

  it('exits 3 when `aws` cannot run, printing the result as JSON', async () => {
    const world = createWorld();

    const result = await run(['issue', 'ses-key', '--issuer', 'AWS SES', ...SES_SETTINGS, '--json'], world.effects);

    expect(result.exitCode).toBe(3);
    expect(JSON.parse(result.stdout)).toMatchObject({
      dryRun: false,
      failure: { step: 'read-user' },
      issuer: 'AWS SES',
      newValue: null,
      pendingRevocation: [],
      proof: null,
      secret: 'ses-key',
      stored: false,
    });
    expectNothingCreated(world.op);
  });
});

// region | Helpers

/**
 * Builds effects over a fake vault, holding `ses-key` when `stored` is set, whose `PATH` does not contain `aws`, so
 * that the SES route's first call fails.
 */
function createWorld({ stored = false }: { readonly stored?: boolean } = {}): {
  effects: RunEffects;
  op: FakeOp;
} {
  const op = createFakeOp({
    items: stored ? [createFakeItem({ credential: 'old', id: 'id-ses', title: 'ses-key' })] : [],
  });
  const harness = createHarness({ config: ONEPASSWORD_CONFIG, env: { PATH: '/nonexistent' } });
  const effects: RunEffects = {
    ...harness.effects,
    openOnePasswordStore: (vault) =>
      createOnePasswordStore({ resolveToken: () => 'ops_token', runOp: op.runOp, vault }),
  };

  return { effects, op };
}

/** Asserts that the run created no item. */
function expectNothingCreated(op: FakeOp): void {
  expect(op.calls.some(({ args }) => args[1] === 'create')).toBe(false);
}

// endregion | Helpers
