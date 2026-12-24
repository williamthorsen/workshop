import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import {
  createFakeVercelApi,
  createFakeVercelToken,
  FAKE_VERCEL_NOW,
  type FakeVercelApi,
  type FakeVercelToken,
} from '../../issuers/test-utils/createFakeVercelApi.ts';
import { createOnePasswordStore } from '../../onepassword/createOnePasswordStore.ts';
import { fingerprintValue } from '../../onepassword/secretConsumers.ts';
import { applySecretMetadata, readSecretMetadata, type SecretMetadata } from '../../onepassword/secretMetadata.ts';
import {
  createFakeItem,
  createFakeOp,
  type FakeOp,
  type FakeOpOptions,
} from '../../onepassword/test-utils/createFakeOp.ts';
import { run, type RunEffects } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from '../test-utils/createHarness.ts';

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};
const DAY = 24 * 60 * 60 * 1000;
const OLD = 'vcp_OLDdeployvalue-a1b2c3';
const CURRENT = 'vcp_NEWdeployvalue-g7h8i9';
const ADMIN = 'vcp_ADMINfullvalue-d4e5f6';
const GITHUB = 'github:owner/repo/VERCEL_TOKEN';
const VERCEL = 'vercel:team/web/VERCEL_TOKEN';
const CURRENT_RECORD = `2026-12-23T12:00:00Z sha256:${fingerprintValue(CURRENT)}`;
const STALE_RECORD = `2026-12-01T12:00:00Z sha256:${fingerprintValue(OLD)}`;
const OLD_TOKEN = createFakeVercelToken({
  activeAt: FAKE_VERCEL_NOW - 2 * DAY,
  createdAt: FAKE_VERCEL_NOW - 10 * DAY,
  expiresAt: FAKE_VERCEL_NOW + 20 * DAY,
  id: 'tok_old',
  name: 'deploy',
  scopes: [{ teamId: 'team_1', type: 'team' }],
  teamId: 'team_1',
  value: OLD,
});
const CURRENT_TOKEN = createFakeVercelToken({ id: 'tok_new', name: 'deploy', value: CURRENT });
const ADMIN_TOKEN = createFakeVercelToken({ expiresAt: undefined, id: 'tok_admin', value: ADMIN });

describe('revoke', () => {
  it('lists each pending token with what Vercel reports of it, and changes nothing', async () => {
    const world = createWorld();

    const result = await run(['revoke', 'deploy-token'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [
        'token tok_old  deploy  created 2026-12-13  expires 2027-01-12  last used 2026-12-21',
        'nothing was revoked; revoke a token with --confirm <id>',
        '',
      ].join('\n'),
    });
    expectUnchanged(world);
  });

  it('revokes the confirmed token and removes it from the item', async () => {
    const world = createWorld({ metadata: { pendingRevocation: 'tok_old,tok_older' } });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [
        'token tok_old  deploy  created 2026-12-13  expires 2027-01-12  last used 2026-12-21  revoked',
        'token tok_older  no longer listed by the issuer',
        'revoked token tok_old; removed it from the tokens pending revocation on deploy-token',
        '',
      ].join('\n'),
    });
    expect(world.api.tokens.find(({ id }) => id === 'tok_old')?.deleted).toBe(true);
    expect(world.api.requests.filter(({ method }) => method === 'DELETE')).toMatchObject([
      { bearer: ADMIN, path: '/v3/user/tokens/tok_old' },
    ]);
    expect(readMetadata(world.op, 'deploy-token').pendingRevocation).toBe('tok_older');
  });

  it('prints the result as JSON under --json', async () => {
    const world = createWorld();

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old', '--json'], world.effects);

    expect(JSON.parse(result.stdout)).toStrictEqual({
      secret: 'deploy-token',
      issuer: 'Vercel',
      creatingSecret: 'vercel-admin',
      confirmed: 'tok_old',
      entries: [
        {
          createdOn: '2026-12-13',
          expiresOn: '2027-01-12',
          id: 'tok_old',
          lastUsedOn: '2026-12-21',
          name: 'deploy',
          status: 'revoked',
        },
      ],
      behindConsumers: [],
      removed: true,
      failure: null,
    });
    expect(readMetadata(world.op, 'deploy-token').pendingRevocation).toBeUndefined();
  });

  it('removes a token that Vercel no longer lists without a request to delete it', async () => {
    const world = createWorld({ tokens: [ADMIN_TOKEN, CURRENT_TOKEN] });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old'], world.effects);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(
      'token tok_old is no longer listed; removed it from the tokens pending revocation on deploy-token',
    );
    expect(world.api.requests.some(({ method }) => method === 'DELETE')).toBe(false);
    expect(readMetadata(world.op, 'deploy-token').pendingRevocation).toBeUndefined();
  });

  it('refuses a confirmation while a consumer is behind, before any request to Vercel', async () => {
    const world = createWorld({
      consumers: [
        { address: GITHUB, record: CURRENT_RECORD },
        { address: VERCEL, record: STALE_RECORD },
      ],
    });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe(
      `thor-secret: revoke: ${VERCEL} is behind the current value of "deploy-token", so the old token may still be in use; push it with thor-secret push deploy-token before revoking\n`,
    );
    expect(world.api.requests).toStrictEqual([]);
    expectUnchanged(world);
  });

  it('lists the tokens and names each consumer that is behind when nothing is confirmed', async () => {
    const world = createWorld({ consumers: [{ address: GITHUB }] });

    const result = await run(['revoke', 'deploy-token'], world.effects);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain(
      `consumer ${GITHUB} is behind the current value; --confirm refuses until it is pushed\n` +
        'nothing was revoked; push the secret to every consumer before revoking a token with --confirm <id>\n',
    );
  });

  it('refuses an ID that the item does not record as pending, before any request to Vercel', async () => {
    const world = createWorld();

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_admin'], world.effects);

    expect(result).toMatchObject({
      exitCode: 1,
      stderr:
        'thor-secret: revoke: "tok_admin" is not pending revocation on "deploy-token"; the pending tokens are tok_old.\n',
    });
    expect(world.api.requests).toStrictEqual([]);
  });

  it('refuses a token that matches the current value', async () => {
    const world = createWorld({ metadata: { pendingRevocation: 'tok_new' } });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_new'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('revocation stopped at check-token: token tok_new matches the current value');
    expectUnchanged(world);
  });

  it('stops when the item does not record any token pending revocation', async () => {
    const world = createWorld({ metadata: { pendingRevocation: undefined } });

    const result = await run(['revoke', 'deploy-token'], world.effects);

    expect(result).toMatchObject({
      exitCode: 1,
      stderr: 'thor-secret: revoke: "deploy-token" does not record any token pending revocation.\n',
    });
  });

  it('stops before any request for an issuer without a revocation route', async () => {
    const world = createWorld({ metadata: { issuer: 'Atlassian', renewalUrl: 'https://id.atlassian.com/tokens' } });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old'], world.effects);

    expect(result).toMatchObject({
      exitCode: 1,
      stderr:
        'thor-secret: revoke: Atlassian does not have a revocation route; revoke the old value at https://id.atlassian.com/tokens\n',
    });
    expect(world.api.requests).toStrictEqual([]);
  });

  it('stops when the creating secret is not stored', async () => {
    const world = createWorld();

    const result = await run(['revoke', 'deploy-token', '--with', 'absent-admin'], world.effects);

    expect(result).toMatchObject({
      exitCode: 1,
      stderr: 'thor-secret: revoke: The creating secret "absent-admin" is not stored.\n',
    });
  });

  it('never writes a value to an output or an API request other than its bearer header', async () => {
    const world = createWorld();

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old', '--json'], world.effects);

    const exposed = [
      result.stdout,
      result.stderr,
      ...world.api.requests.map(({ body, path, query }) => `${path}${query}${JSON.stringify(body)}`),
    ].join('\n');
    for (const value of [OLD, CURRENT, ADMIN]) expect(exposed).not.toContain(value);
  });

  it('exits 3 when Vercel cannot be reached', async () => {
    const world = createWorld();
    const effects: RunEffects = { ...world.effects, fetch: () => Promise.reject(new TypeError('fetch failed')) };

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old'], effects);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toContain("revocation stopped at list-tokens: Vercel's API could not be reached");
  });

  it('points to --with when Vercel refuses a secret that authenticated itself', async () => {
    const world = createWorld({ metadata: { rotatedWith: undefined }, tokens: [OLD_TOKEN] });

    const result = await run(['revoke', 'deploy-token'], world.effects);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toContain('name a stored Full Account token with --with <service>[:<account>]');
  });

  it('exits 3 and says that the token is revoked when the item cannot be updated', async () => {
    const world = createWorld({ op: { failures: { 'item edit': { status: 1, stderr: 'rate limited\n' } } } });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old'], world.effects);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toMatch(
      /^revocation stopped at record: 1Password: .+; it is revoked, and its ID is still recorded on "deploy-token"$/m,
    );
    expect(world.api.tokens.find(({ id }) => id === 'tok_old')?.deleted).toBe(true);
  });

  it('refuses the keychain backend', async () => {
    const world = createWorld();

    const result = await run(['revoke', 'deploy-token', '--backend', 'keychain'], world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('`revoke` requires the 1password backend');
  });
});

// region | Helpers

/**
 * Builds effects over a fake vault holding `deploy-token`, whose issuer is Vercel, whose value is the rotated team
 * token `CURRENT`, and which records `tok_old` as pending revocation and `vercel-admin` as its creating secret; and
 * `vercel-admin`, whose value is the Full Account token `ADMIN`; with a fake Vercel API holding `tokens`.
 */
function createWorld({
  consumers = [
    { address: GITHUB, record: CURRENT_RECORD },
    { address: VERCEL, record: CURRENT_RECORD },
  ],
  metadata = {},
  op: opOptions = {},
  tokens = [ADMIN_TOKEN, OLD_TOKEN, CURRENT_TOKEN],
}: {
  consumers?: ReadonlyArray<{ address: string; record?: string }>;
  metadata?: Partial<Record<keyof SecretMetadata, string | undefined>>;
  op?: FakeOpOptions;
  tokens?: readonly FakeVercelToken[];
} = {}): World {
  const recorded = { issuer: 'Vercel', pendingRevocation: 'tok_old', rotatedWith: 'vercel-admin', ...metadata };
  const op = createFakeOp({
    ...opOptions,
    items: [
      applySecretMetadata(
        createFakeItem({ consumers, credential: CURRENT, id: 'id-deploy', title: 'deploy-token' }),
        Object.fromEntries(Object.entries(recorded).filter(([, value]) => value !== undefined)),
      ),
      createFakeItem({ credential: ADMIN, id: 'id-admin', title: 'vercel-admin' }),
    ],
  });
  const api = createFakeVercelApi({ tokens });
  const harness = createHarness({ config: ONEPASSWORD_CONFIG, now: new Date(FAKE_VERCEL_NOW) });
  const effects: RunEffects = {
    ...harness.effects,
    fetch: api.fetch,
    openOnePasswordStore: (vault) =>
      createOnePasswordStore({ resolveToken: () => 'ops_token', runOp: op.runOp, vault }),
  };

  return { api, effects, op };
}

/** Asserts that nothing was deleted at Vercel and the vault was not edited. */
function expectUnchanged(world: World): void {
  expect(world.api.requests.some(({ method }) => method !== 'GET')).toBe(false);
  expect(world.op.calls.some(({ args }) => args[1] === 'edit')).toBe(false);
}

/** Reads the metadata of the fake vault's item whose title is `title`. */
function readMetadata(op: FakeOp, title: string): SecretMetadata {
  const item = op.items.find((candidate) => candidate['title'] === title);
  if (item === undefined) throw new Error(`The fake vault does not hold ${title}.`);

  return readSecretMetadata(item);
}

/** What a test acts on: the effects, and the fakes behind them. */
interface World {
  readonly api: FakeVercelApi;
  readonly effects: RunEffects;
  readonly op: FakeOp;
}

// endregion | Helpers
