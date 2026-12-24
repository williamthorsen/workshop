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
import { DevToolsError, type DevToolsPageOptions } from '../../portable/openDevToolsPage.ts';
import {
  createFakeRevokePage,
  type FakeRevokePageCall,
  type FakeRevokePageOptions,
} from '../../test-utils/createFakeRevokePage.ts';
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
      route: 'api',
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

describe('revoke in the browser', () => {
  const ATLASSIAN = {
    issuer: 'Atlassian',
    pendingRevocation: 'old 2026-06',
    renewalUrl: 'https://id.atlassian.com/tokens',
  };
  const ENDPOINT = 'http://127.0.0.1:19400';
  const SELECTORS = {
    confirmSelector: '[data-testid="confirm"]',
    dialogSelector: '[role="dialog"]',
    revokeSelector: '[data-testid="deleteApiToken-old 2026-06"]',
  };
  const BROWSER_ARGS = [
    '--endpoint',
    ENDPOINT,
    '--revoke-selector',
    SELECTORS.revokeSelector,
    '--dialog-selector',
    SELECTORS.dialogSelector,
    '--confirm-selector',
    SELECTORS.confirmSelector,
    '--timeout',
    '2',
  ];
  const CONFIRM_ARGS = ['revoke', 'deploy-token', '--confirm', 'old 2026-06', ...BROWSER_ARGS];

  it('lists each pending label without opening a page or making a request', async () => {
    const world = createWorld({ metadata: ATLASSIAN });

    const result = await run(['revoke', 'deploy-token'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [
        'token old 2026-06  pending revocation in the browser',
        'nothing was revoked; revoke a token in the browser with --confirm <label>, --endpoint, --revoke-selector, --dialog-selector, and --confirm-selector',
        '',
      ].join('\n'),
    });
    expect(world.api.requests).toStrictEqual([]);
    expect(world.devToolsCalls).toStrictEqual([]);
  });

  it('revokes the confirmed label in the browser and removes it from the item', async () => {
    const world = createWorld({ metadata: ATLASSIAN, page: {} });

    const result = await run([...CONFIRM_ARGS, '--page', 'https://id.atlassian.com/', '--json'], world.effects);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      secret: 'deploy-token',
      issuer: 'Atlassian',
      route: 'browser',
      creatingSecret: null,
      confirmed: 'old 2026-06',
      entries: [
        { createdOn: null, expiresOn: null, id: 'old 2026-06', lastUsedOn: null, name: null, status: 'revoked' },
      ],
      behindConsumers: [],
      removed: true,
      failure: null,
    });
    expect(world.devToolsCalls).toStrictEqual([{ endpoint: ENDPOINT, urlPrefix: 'https://id.atlassian.com/' }]);
    expect(world.pageCalls).toContain('click-confirm');
    expect(readMetadata(world.op, 'deploy-token').pendingRevocation).toBeUndefined();
    expect(world.api.requests).toStrictEqual([]);
  });

  it('refuses a dialog that does not name the label, and keeps the label pending', async () => {
    const world = createWorld({ metadata: ATLASSIAN, page: { dialog: 'unnamed' } });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(
      'revocation stopped at check-dialog: The dialog does not name "old 2026-06", so it was left open without confirming.',
    );
    expect(world.pageCalls).not.toContain('click-confirm');
    expectUnchanged(world);
  });

  it('names --already-revoked when the revoke control is not on the page', async () => {
    const world = createWorld({ metadata: ATLASSIAN, page: { revokeTargets: 0 } });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(
      'revocation stopped at find-revoke: The revoke selector matches 0 elements, and one is expected. When the developer confirms that the issuer no longer lists the token, remove its label with thor-secret revoke deploy-token --confirm "old 2026-06" --already-revoked',
    );
    expectUnchanged(world);
  });

  it('removes a label with --already-revoked without opening a page', async () => {
    const world = createWorld({ metadata: ATLASSIAN });

    const result = await run(
      ['revoke', 'deploy-token', '--confirm', 'old 2026-06', '--already-revoked'],
      world.effects,
    );

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [
        'token old 2026-06  pending revocation in the browser',
        'token old 2026-06 is no longer listed; removed it from the tokens pending revocation on deploy-token',
        '',
      ].join('\n'),
    });
    expect(world.devToolsCalls).toStrictEqual([]);
    expect(readMetadata(world.op, 'deploy-token').pendingRevocation).toBeUndefined();
  });

  it('refuses --already-revoked for an issuer with an API', async () => {
    const world = createWorld();

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old', '--already-revoked'], world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Vercel reports its tokens through its API; revoke without --already-revoked.');
    expectUnchanged(world);
  });

  it('keeps the label pending when the revoke control is still listed after the reload', async () => {
    const world = createWorld({ metadata: ATLASSIAN, page: { revokeTargetsAfterReload: 1 } });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('revocation stopped at verify:');
    expectUnchanged(world);
  });

  it('exits 3 when the browser cannot be reached', async () => {
    const world = createWorld({
      metadata: ATLASSIAN,
      page: new DevToolsError('unreachable', 'The browser could not be reached.'),
    });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toContain('revocation stopped at open-page: The browser could not be reached.');
  });

  it('reports a page that --page does not select as a usage error', async () => {
    const world = createWorld({
      metadata: ATLASSIAN,
      page: new DevToolsError('ambiguous-page', 'Several pages are open.'),
    });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Several pages are open. Name the page with --page <url-prefix>.');
  });

  it('exits 3 and says that the token is revoked when the item cannot be updated', async () => {
    const world = createWorld({
      metadata: ATLASSIAN,
      op: { failures: { 'item edit': { status: 1, stderr: 'rate limited\n' } } },
      page: {},
    });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toMatch(
      /^revocation stopped at record: 1Password: .+; it is revoked, and its label is still recorded on "deploy-token"; remove it with thor-secret revoke deploy-token --confirm "old 2026-06" --already-revoked$/m,
    );
  });

  it('names the browser options and the token page for a confirmation without them', async () => {
    const world = createWorld({ metadata: ATLASSIAN });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'old 2026-06'], world.effects);

    expect(result).toMatchObject({
      exitCode: 1,
      stderr:
        'thor-secret: revoke: Atlassian does not have a revocation API; revoke "old 2026-06" in the browser at https://id.atlassian.com/tokens with --endpoint, --revoke-selector, --dialog-selector, and --confirm-selector\n',
    });
    expect(world.devToolsCalls).toStrictEqual([]);
  });

  it('refuses a confirmation while a consumer is behind, before opening a page', async () => {
    const world = createWorld({
      consumers: [{ address: GITHUB, record: STALE_RECORD }],
      metadata: ATLASSIAN,
      page: {},
    });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('is behind the current value of "deploy-token"');
    expect(world.devToolsCalls).toStrictEqual([]);
  });

  it('refuses a label that is not pending, before opening a page', async () => {
    const world = createWorld({ metadata: ATLASSIAN, page: {} });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'other', ...BROWSER_ARGS], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('"other" is not pending revocation on "deploy-token"');
    expect(world.devToolsCalls).toStrictEqual([]);
  });

  it('refuses the browser options for an issuer with an API', async () => {
    const world = createWorld({ page: {} });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old', ...BROWSER_ARGS], world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(
      "Vercel has a revocation API; revoke without --endpoint and the browser's selectors.",
    );
    expect(world.devToolsCalls).toStrictEqual([]);
    expectUnchanged(world);
  });

  it.each([
    [
      'a selector without --endpoint',
      ['--confirm', 'old 2026-06', '--revoke-selector', 'x'],
      '--revoke-selector revokes in the browser and requires --endpoint.',
    ],
    [
      '--endpoint without --confirm',
      BROWSER_ARGS,
      '--endpoint revokes one token in the browser and requires --confirm <label>.',
    ],
    [
      '--with with --endpoint',
      ['--confirm', 'old 2026-06', '--with', 'admin', ...BROWSER_ARGS],
      '--with authenticates an API and cannot be used with --endpoint.',
    ],
    ['a missing selector', ['--confirm', 'old 2026-06', '--endpoint', ENDPOINT], '--revoke-selector is required.'],
    ['--already-revoked without --confirm', ['--already-revoked'], '--already-revoked requires --confirm <label>.'],
    [
      '--already-revoked with --endpoint',
      ['--confirm', 'old 2026-06', '--already-revoked', ...BROWSER_ARGS],
      '--already-revoked removes a label without a page and cannot be used with --endpoint.',
    ],
  ])('refuses %s before reading the item', async (_case, options, message) => {
    const world = createWorld({ metadata: ATLASSIAN });

    const result = await run(['revoke', 'deploy-token', ...options], world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(message);
    expect(world.op.calls).toStrictEqual([]);
  });

  it('documents the browser route in its help', async () => {
    const result = await run(['revoke', '--help'], createHarness().effects);

    for (const option of ['--endpoint', '--revoke-selector', '--dialog-selector', '--confirm-selector']) {
      expect(result.stdout).toContain(option);
    }
    expect(result.stdout).toContain('A dialog that does not name the label is left open without confirming.');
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
  page: pageOptions,
  tokens = [ADMIN_TOKEN, OLD_TOKEN, CURRENT_TOKEN],
}: {
  consumers?: ReadonlyArray<{ address: string; record?: string }>;
  metadata?: Partial<Record<keyof SecretMetadata, string | undefined>>;
  op?: FakeOpOptions;
  /** The page that the browser shows, as the fake page's options, or the error that opening it rejects with. */
  page?:
    | Error
    | Omit<
        FakeRevokePageOptions,
        'confirmSelector' | 'dialogSelector' | 'label' | 'revokeSelector' | 'timeoutMilliseconds'
      >;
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
  const fakePage =
    pageOptions === undefined || pageOptions instanceof Error
      ? undefined
      : createFakeRevokePage({
          confirmSelector: '[data-testid="confirm"]',
          dialogSelector: '[role="dialog"]',
          label: 'old 2026-06',
          revokeSelector: '[data-testid="deleteApiToken-old 2026-06"]',
          timeoutMilliseconds: 2000,
          ...pageOptions,
        });
  const harness = createHarness({
    config: ONEPASSWORD_CONFIG,
    now: new Date(FAKE_VERCEL_NOW),
    ...(pageOptions instanceof Error ? { page: pageOptions } : fakePage !== undefined && { page: fakePage.page }),
  });
  const effects: RunEffects = {
    ...harness.effects,
    fetch: api.fetch,
    openOnePasswordStore: (vault) =>
      createOnePasswordStore({ resolveToken: () => 'ops_token', runOp: op.runOp, vault }),
  };

  return { api, devToolsCalls: harness.state.devToolsCalls, effects, op, pageCalls: fakePage?.calls ?? [] };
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
  /** The options of each page that the command opened. */
  readonly devToolsCalls: readonly DevToolsPageOptions[];
  readonly effects: RunEffects;
  readonly op: FakeOp;
  /** The scripts that reached the fake page, by name. */
  readonly pageCalls: readonly FakeRevokePageCall[];
}

// endregion | Helpers
