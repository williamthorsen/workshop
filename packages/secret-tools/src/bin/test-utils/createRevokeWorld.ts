import { expect } from 'vitest';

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
import type { DevToolsPageOptions } from '../../portable/openDevToolsPage.ts';
import {
  createFakeRevokePage,
  type FakeRevokePageCall,
  type FakeRevokePageOptions,
} from '../../test-utils/createFakeRevokePage.ts';
import type { RunEffects } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from './createHarness.ts';

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};
const DAY = 24 * 60 * 60 * 1000;
export const OLD = 'vcp_OLDdeployvalue-a1b2c3';
export const CURRENT = 'vcp_NEWdeployvalue-g7h8i9';
export const ADMIN = 'vcp_ADMINfullvalue-d4e5f6';
export const GITHUB = 'github:owner/repo/VERCEL_TOKEN';
export const VERCEL = 'vercel:team/web/VERCEL_TOKEN';
export const CURRENT_RECORD = `2026-12-23T12:00:00Z sha256:${fingerprintValue(CURRENT)}`;
export const STALE_RECORD = `2026-12-01T12:00:00Z sha256:${fingerprintValue(OLD)}`;
export const OLD_TOKEN = createFakeVercelToken({
  activeAt: FAKE_VERCEL_NOW - 2 * DAY,
  createdAt: FAKE_VERCEL_NOW - 10 * DAY,
  expiresAt: FAKE_VERCEL_NOW + 20 * DAY,
  id: 'tok_old',
  name: 'deploy',
  scopes: [{ teamId: 'team_1', type: 'team' }],
  teamId: 'team_1',
  value: OLD,
});
export const CURRENT_TOKEN = createFakeVercelToken({ id: 'tok_new', name: 'deploy', value: CURRENT });
export const ADMIN_TOKEN = createFakeVercelToken({ expiresAt: undefined, id: 'tok_admin', value: ADMIN });

/**
 * Builds effects over a fake vault holding `deploy-token`, whose issuer is Vercel, whose value is the rotated team
 * token `CURRENT`, and which records `tok_old` as pending revocation and `vercel-admin` as its creating secret; and
 * `vercel-admin`, whose value is the Full Account token `ADMIN`; with a fake Vercel API holding `tokens`.
 */
export function createRevokeWorld({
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
} = {}): RevokeWorld {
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
export function expectUnchanged(world: RevokeWorld): void {
  expect(world.api.requests.some(({ method }) => method !== 'GET')).toBe(false);
  expect(world.op.calls.some(({ args }) => args[1] === 'edit')).toBe(false);
}

/** Reads the metadata of the fake vault's item whose title is `title`. */
export function readMetadata(op: FakeOp, title: string): SecretMetadata {
  const item = op.items.find((candidate) => candidate['title'] === title);
  if (item === undefined) throw new Error(`The fake vault does not hold ${title}.`);

  return readSecretMetadata(item);
}

/** What a test acts on: the effects, and the fakes behind them. */
export interface RevokeWorld {
  readonly api: FakeVercelApi;
  /** The options of each page that the command opened. */
  readonly devToolsCalls: readonly DevToolsPageOptions[];
  readonly effects: RunEffects;
  readonly op: FakeOp;
  /** The scripts that reached the fake page, by name. */
  readonly pageCalls: readonly FakeRevokePageCall[];
}
