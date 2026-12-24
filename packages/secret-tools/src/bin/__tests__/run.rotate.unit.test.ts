import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import {
  createFakeConsumerClis,
  type FakeConsumerClis,
  type FakeConsumerClisOptions,
} from '../../consumers/test-utils/createFakeConsumerClis.ts';
import {
  createFakeVercelApi,
  createFakeVercelToken,
  FAKE_VERCEL_NOW,
  type FakeVercelApi,
  type FakeVercelApiOptions,
  type FakeVercelToken,
} from '../../issuers/test-utils/createFakeVercelApi.ts';
import { createOnePasswordStore } from '../../onepassword/createOnePasswordStore.ts';
import { applySecretMetadata, readSecretMetadata, type SecretMetadata } from '../../onepassword/secretMetadata.ts';
import {
  createFakeItem,
  createFakeOp,
  type FakeOp,
  type FakeOpOptions,
} from '../../onepassword/test-utils/createFakeOp.ts';
import { createPushRecord } from '../../onepassword/test-utils/createPushRecord.ts';
import { run, type RunEffects } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from '../test-utils/createHarness.ts';

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};
const DAY = 24 * 60 * 60 * 1000;
const OLD = 'vcp_OLDdeployvalue-a1b2c3';
const ADMIN = 'vcp_ADMINfullvalue-d4e5f6';
const GITHUB = 'github:owner/repo/VERCEL_TOKEN';
const VERCEL = 'vercel:team/web/VERCEL_TOKEN';
const VERCEL_OTHER = 'vercel:team/web/DEPLOY_TOKEN';
const KEY_ID = 'vercel:team/web/TOKEN_ID#username';
const TEAM_TOKEN = createFakeVercelToken({
  createdAt: FAKE_VERCEL_NOW - 10 * DAY,
  expiresAt: FAKE_VERCEL_NOW + 20 * DAY,
  id: 'tok_old',
  name: 'deploy',
  scopes: [{ teamId: 'team_1', type: 'team' }],
  teamId: 'team_1',
  value: OLD,
});
/** The username of the item that `createFakeItem` builds. */
const FIXTURE_USERNAME = 'probe-user';
const ADMIN_TOKEN = createFakeVercelToken({ expiresAt: undefined, id: 'tok_admin', value: ADMIN });

describe('rotate', () => {
  it('creates a successor with the old scope and lifetime, stores it, pushes it, and redeploys each project once', async () => {
    const world = createWorld();

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [
        'created token tok_new1 with vercel-admin, expiring 2027-01-22',
        'stored deploy-token',
        `pushed ${GITHUB}`,
        `pushed ${VERCEL}`,
        `pushed ${VERCEL_OTHER}`,
        'redeployed team/web, serving https://team-web-1.vercel.app',
        'token tok_old is ready to revoke once nothing uses it; revoke it with thor-secret revoke deploy-token --confirm tok_old',
        '',
      ].join('\n'),
    });
    const successor = world.api.tokens.find(({ id }) => id === 'tok_new1');
    expect(successor).toMatchObject({ expiresAt: FAKE_VERCEL_NOW + 30 * DAY, name: 'deploy', teamId: 'team_1' });
    expect(world.api.tokens.find(({ id }) => id === 'tok_old')?.deleted).toBeUndefined();
    expect(readMetadata(world.op, 'deploy-token')).toMatchObject({
      expiresOn: '2027-01-22',
      pendingRevocation: 'tok_old',
      rotatedWith: 'vercel-admin',
    });
    expect(world.clis.githubSecrets.get('owner/repo/VERCEL_TOKEN')).toBe(successor?.value);
    expect(world.clis.redeploys).toStrictEqual(['team/web']);
  });

  it('never writes either value to an output, an argument, or an API request other than its bearer header', async () => {
    const world = createWorld();

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin', '--json'], world.effects);

    const newValue = world.api.tokens.find(({ id }) => id === 'tok_new1')?.value ?? 'unset';
    const exposed = [
      result.stdout,
      result.stderr,
      ...world.clis.calls.flatMap(({ args }) => args),
      ...world.api.requests.map(({ body, path, query }) => `${path}${query}${JSON.stringify(body)}`),
    ].join('\n');
    for (const value of [OLD, ADMIN, newValue]) expect(exposed).not.toContain(value);
  });

  it('prints the result as JSON under --json', async () => {
    const world = createWorld({ consumers: [{ address: VERCEL }] });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin', '--json'], world.effects);

    expect(JSON.parse(result.stdout)).toStrictEqual({
      secret: 'deploy-token',
      dryRun: false,
      resumed: false,
      issuer: 'Vercel',
      creatingSecret: 'vercel-admin',
      newToken: { expiresOn: '2027-01-22', id: 'tok_new1' },
      stored: true,
      proof: null,
      consumers: [{ address: VERCEL, status: 'pushed', pushedAt: '2026-12-23T12:00:00Z', detail: null }],
      deployments: [{ project: 'team/web', status: 'serving', url: 'https://team-web-1.vercel.app', detail: null }],
      pendingRevocation: 'tok_old',
      failure: null,
    });
  });

  it('authenticates a later rotation with the secret that the item records', async () => {
    const world = createWorld({ metadata: { rotatedWith: 'vercel-admin' } });

    const result = await run(['rotate', 'deploy-token'], world.effects);

    expect(result.exitCode).toBe(0);
    expect(world.api.requests.every(({ bearer }) => bearer === ADMIN)).toBe(true);
  });

  it('lets a Full Account token rotate itself', async () => {
    const world = createWorld({ tokens: [createFakeVercelToken({ id: 'tok_old', value: OLD })] });

    const result = await run(['rotate', 'deploy-token'], world.effects);

    expect(result.exitCode).toBe(0);
    expect(world.api.requests.every(({ bearer }) => bearer === OLD)).toBe(true);
    expect(readMetadata(world.op, 'deploy-token')).not.toHaveProperty('rotatedWith');
  });

  it('refuses a creating token without the Full Account scope, naming it, and changes nothing', async () => {
    const world = createWorld();

    const result = await run(['rotate', 'deploy-token'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(
      'rotation stopped at check-creating-token: the creating token does not have the Full Account scope',
    );
    expect(result.stdout).toContain('name a stored Full Account token with --with <service>[:<account>]');
    expectUnchanged(world);
  });

  it('refuses when the account does not list the stored token', async () => {
    const world = createWorld({ tokens: [ADMIN_TOKEN] });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('rotation stopped at find-old-token:');
    expectUnchanged(world);
  });

  it('refuses a scope that the successor cannot copy', async () => {
    const world = createWorld({ tokens: [ADMIN_TOKEN, { ...TEAM_TOKEN, scope: 'sudo' }] });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('rotation stopped at copy-scope:');
    expectUnchanged(world);
  });

  it('deletes the created token when the store fails, and keeps the old value', async () => {
    const world = createWorld({ op: { failures: { 'item edit': { status: 1, stderr: 'rate limited\n' } } } });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toMatch(
      /rotation stopped at store: .*deleted the new token tok_new1; deploy-token keeps its old value/,
    );
    expect(world.api.tokens.find(({ id }) => id === 'tok_new1')?.deleted).toBe(true);
    expect(world.clis.calls).toStrictEqual([]);
  });

  it('keeps the IDs of earlier tokens that are pending revocation', async () => {
    const world = createWorld({ metadata: { pendingRevocation: 'tok_earlier' } });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result.exitCode).toBe(0);
    expect(readMetadata(world.op, 'deploy-token').pendingRevocation).toBe('tok_earlier,tok_old');
  });

  it('reports a 1Password failure after the store at the push step, naming the rerun that recovers', async () => {
    const world = createWorld();
    let edited = false;
    const effects: RunEffects = {
      ...world.effects,
      openOnePasswordStore: (vault) =>
        createOnePasswordStore({
          resolveToken: () => 'ops_token',
          runOp: (args, options) => {
            if (edited) return { status: 1, stderr: '[ERROR] 2026/12/23 05:00:56 rate limited\n', stdout: '' };
            if (args[1] === 'edit') edited = true;
            return world.op.runOp(args, options);
          },
          vault,
        }),
    };

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin', '--json'], effects);

    expect(result.exitCode).toBe(3);
    expect(JSON.parse(result.stdout)).toMatchObject({
      failure: { step: 'push' },
      newToken: { id: 'tok_new1' },
      pendingRevocation: 'tok_old',
      stored: true,
    });
    expect(result.stdout).toContain(
      'the new token is stored, so run thor-secret rotate deploy-token again, which resumes with it, before revoking the old token',
    );
    expect(world.clis.calls).toStrictEqual([]);
  });

  it('reports a redeploy that does not serve production and exits 1', async () => {
    const world = createWorld({ clis: { rolledBack: ['team/web'] } });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('redeployed team/web, not serving:');
  });

  it('goes on past a failed consumer and does not redeploy a project that was not pushed', async () => {
    const world = createWorld({
      clis: { failures: { 'vercel env add': { status: 1, stderr: 'Error: forbidden\n' } } },
      consumers: [{ address: GITHUB }, { address: VERCEL }],
    });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(`pushed ${GITHUB}\nfailed ${VERCEL}: Error: forbidden`);
    expect(world.clis.redeploys).toStrictEqual([]);
  });

  it("pushes a #username consumer the item's username rather than the new token", async () => {
    const world = createWorld({
      consumers: [{ address: VERCEL }, { address: KEY_ID }],
      metadata: { username: 'id-1' },
    });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result.exitCode).toBe(0);
    const writes = world.clis.calls.filter(({ args }) => args[1] === 'add');
    expect(writes.map(({ args, stdin }) => [args[2], stdin === 'id-1'])).toStrictEqual([
      ['VERCEL_TOKEN', false],
      ['TOKEN_ID', true],
    ]);
  });

  it('fails a #username consumer of an item without a username under --dry-run', async () => {
    const world = createWorld({ consumers: [{ address: KEY_ID }, { address: GITHUB }], metadata: { username: '' } });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin', '--dry-run'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(`failed ${KEY_ID}: the item does not have a username\nwould push ${GITHUB}`);
    expect(result.stdout).toContain('would rotate deploy-token');
    expectUnchanged(world);
  });

  it('runs only reads under --dry-run', async () => {
    const world = createWorld();

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin', '--dry-run'], world.effects);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe(
      [
        `would push ${GITHUB}`,
        `would push ${VERCEL}`,
        `would push ${VERCEL_OTHER}`,
        'would rotate deploy-token, replacing token tok_old',
        '',
      ].join('\n'),
    );
    expect(world.api.requests.every(({ method }) => method === 'GET')).toBe(true);
    expectUnchanged(world);
  });

  it('resumes with the stored value while a consumer is behind it, pushing every consumer and redeploying', async () => {
    const world = createWorld({
      consumers: [{ address: GITHUB, record: '' }, { address: VERCEL }],
      metadata: { pendingRevocation: 'tok_old' },
    });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result).toMatchObject({ exitCode: 0, stderr: '' });
    expect(result.stdout).toBe(
      [
        `resuming with the stored value of deploy-token; behind: ${GITHUB}`,
        `pushed ${GITHUB}`,
        `pushed ${VERCEL}`,
        'redeployed team/web, serving https://team-web-1.vercel.app',
        'token tok_old is ready to revoke once nothing uses it; revoke it with thor-secret revoke deploy-token --confirm tok_old',
        '',
      ].join('\n'),
    );
    expect(world.api.requests).toStrictEqual([]);
    expect(world.op.calls.filter(({ args }) => args[1] === 'edit')).toHaveLength(1);
    expect(readMetadata(world.op, 'deploy-token').pendingRevocation).toBe('tok_old');
  });

  it('closes a resume without a token pending revocation by naming the stored value', async () => {
    const world = createWorld({ consumers: [{ address: GITHUB, record: '' }] });

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], world.effects);

    expect(result.stdout).toContain('every consumer of deploy-token has the stored value\n');
  });

  it('reports a resume under --dry-run and --json', async () => {
    const world = createWorld({ consumers: [{ address: GITHUB, record: '' }] });

    const text = await run(['rotate', 'deploy-token', '--with', 'vercel-admin', '--dry-run'], world.effects);
    const json = await run(['rotate', 'deploy-token', '--with', 'vercel-admin', '--dry-run', '--json'], world.effects);

    expect(text.stdout).toBe(
      [
        `would resume with the stored value of deploy-token; behind: ${GITHUB}`,
        `would push ${GITHUB}`,
        'would resume deploy-token',
        '',
      ].join('\n'),
    );
    expect(JSON.parse(json.stdout)).toMatchObject({ dryRun: true, newToken: null, resumed: true, stored: false });
    expectUnchanged(world);
  });

  it('names the renewal page for an issuer without a creation route', async () => {
    const world = createWorld({ metadata: { issuer: 'Atlassian', renewalUrl: 'https://id.atlassian.com/tokens' } });

    const result = await run(['rotate', 'deploy-token'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 1,
      stderr:
        'thor-secret: rotate: Atlassian does not have a creation route; create the successor at https://id.atlassian.com/tokens under a new label and store it with thor-secret capture deploy-token --label <label>\n',
      stdout: '',
    });
    expect(world.api.requests).toStrictEqual([]);
  });

  it('asks for the issuer of a secret that does not record one', async () => {
    const world = createWorld({ metadata: { issuer: undefined } });

    const result = await run(['rotate', 'deploy-token'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('record it with thor-secret set deploy-token --issuer <name>');
  });

  it('exits 1 for a secret or a creating secret that is not stored', async () => {
    const world = createWorld();

    await expect(run(['rotate', 'absent'], world.effects)).resolves.toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining('"absent" is not stored'),
    });
    await expect(run(['rotate', 'deploy-token', '--with', 'absent:me'], world.effects)).resolves.toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining('The creating secret "absent:me" is not stored.'),
    });
    expect(world.api.requests).toStrictEqual([]);
  });

  it('exits 3 when Vercel cannot be reached', async () => {
    const world = createWorld();
    const effects: RunEffects = {
      ...world.effects,
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    };

    const result = await run(['rotate', 'deploy-token', '--with', 'vercel-admin'], effects);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toContain("rotation stopped at read-creating-token: Vercel's API could not be reached");
  });

  it('refuses the keychain backend', async () => {
    const world = createWorld();

    const result = await run(['rotate', 'deploy-token', '--backend', 'keychain'], world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('`rotate` requires the 1password backend');
  });
});

// region | Helpers

/**
 * Builds effects over a fake vault holding `deploy-token`, whose issuer is Vercel and whose value is the team token
 * `OLD`, and `vercel-admin`, whose value is the Full Account token `ADMIN`; a fake Vercel API holding `tokens`; and
 * fake `gh` and `vercel`.
 */
function createWorld({
  clis: clisOptions = {},
  consumers = [{ address: GITHUB }, { address: VERCEL }, { address: VERCEL_OTHER }],
  metadata = {},
  op: opOptions = {},
  tokens = [ADMIN_TOKEN, TEAM_TOKEN],
}: {
  clis?: FakeConsumerClisOptions;
  /** Each consumer is current unless it gives its own `record`. */
  consumers?: ReadonlyArray<{ address: string; record?: string }>;
  metadata?: Partial<Record<keyof SecretMetadata, string | undefined>>;
  op?: FakeOpOptions;
  tokens?: FakeVercelApiOptions['tokens'] & readonly FakeVercelToken[];
} = {}): World {
  const recorded = { issuer: 'Vercel', ...metadata };
  const op = createFakeOp({
    ...opOptions,
    items: [
      applySecretMetadata(
        createFakeItem({
          consumers: consumers.map(({ address, record }) => ({
            address,
            record: record ?? recordCurrentPush(address, recorded.username ?? FIXTURE_USERNAME),
          })),
          credential: OLD,
          id: 'id-deploy',
          title: 'deploy-token',
        }),
        Object.fromEntries(Object.entries(recorded).filter(([, value]) => value !== undefined)),
      ),
      createFakeItem({ credential: ADMIN, id: 'id-admin', title: 'vercel-admin' }),
    ],
  });
  const api = createFakeVercelApi({ tokens });
  const clis = createFakeConsumerClis(clisOptions);
  const harness = createHarness({ config: ONEPASSWORD_CONFIG, now: new Date(FAKE_VERCEL_NOW) });
  const effects: RunEffects = {
    ...harness.effects,
    fetch: api.fetch,
    openOnePasswordStore: (vault) =>
      createOnePasswordStore({ resolveToken: () => 'ops_token', runOp: op.runOp, vault }),
    runConsumerCli: clis.runCli,
  };

  return { api, clis, effects, op };
}

/** Asserts that the rotation created, stored, pushed, and redeployed nothing. */
function expectUnchanged(world: World): void {
  expect(world.api.requests.some(({ method }) => method !== 'GET')).toBe(false);
  expect(world.op.calls.some(({ args }) => args[1] === 'edit')).toBe(false);
  expect(world.clis.calls.some(({ args }) => args[0] === 'redeploy' || args[1] === 'add')).toBe(false);
}

/** Reads the metadata of the fake vault's item whose title is `title`. */
function readMetadata(op: FakeOp, title: string): SecretMetadata {
  const item = op.items.find((candidate) => candidate['title'] === title);
  if (item === undefined) throw new Error(`The fake vault does not hold ${title}.`);

  return readSecretMetadata(item);
}

/** Builds the record of a push of the field that `address` receives, or an empty record for an empty field. */
function recordCurrentPush(address: string, username: string): string {
  const value = address.endsWith('#username') ? username : OLD;

  return value === '' ? '' : createPushRecord(value);
}

/** What a test acts on: the effects, and the fakes behind them. */
interface World {
  readonly api: FakeVercelApi;
  readonly clis: FakeConsumerClis;
  readonly effects: RunEffects;
  readonly op: FakeOp;
}

// endregion | Helpers
