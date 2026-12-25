import { describe, expect, it } from 'vitest';

import type { IssuedValue, IssuePlan, IssuerRoute, RouteContext, RouteResult } from '../../issuers/issuerRoute.ts';
import { createOnePasswordStore, type OnePasswordStore } from '../../onepassword/createOnePasswordStore.ts';
import { applySecretMetadata } from '../../onepassword/secretMetadata.ts';
import { createFakeItem, createFakeOp, type FakeOpOptions } from '../../onepassword/test-utils/createFakeOp.ts';
import { issueSecret } from '../issueSecret.ts';
import { createHarness } from '../test-utils/createHarness.ts';

const NEW = 'NEW-SECRET-c3d4';
const QUERY = { service: 'ses-key' };
const SETTINGS = { from: 'sign-in@example.com', profile: 'admin', region: 'ca-central-1', user: 'app-ses' };
const ISSUED: IssuedValue = { id: 'AKIANEW', pendingEntries: ['AKIAOLD'], username: 'AKIANEW', value: NEW };
const OP_DOWN = { status: 1, stderr: '[ERROR] 2026/12/24 05:00:56 1Password: down\n' };

describe(issueSecret, () => {
  it('creates, stores, then proves the value, recording the issuer, settings, username, and pending entries', async () => {
    const world = createWorld();

    const outcome = await issueSecret(world.input);

    expect(world.calls).toStrictEqual(['issue', 'prove']);
    expect(world.storedAtProof).toStrictEqual({ credential: { username: 'AKIANEW', value: NEW }, value: NEW });
    expect(readItem(world.store)).toMatchObject({
      metadata: { issuer: 'Issuing', pendingRevocation: 'AKIAOLD', settings: SETTINGS, username: 'AKIANEW' },
      value: NEW,
    });
    expect(outcome).toStrictEqual({
      exitCode: 0,
      kind: 'reported',
      report: {
        dryRun: false,
        failure: null,
        issuer: 'Issuing',
        newValue: { expiresOn: null, id: 'AKIANEW' },
        pendingRevocation: ['AKIAOLD'],
        proof: 'proved',
        secret: 'ses-key',
        stored: true,
      },
    });
  });

  it('passes the proof a context that contains the stored metadata and value', async () => {
    const world = createWorld();

    await issueSecret(world.input);

    expect(world.proofContext?.stored).toStrictEqual({
      metadata: { issuer: 'Issuing', pendingRevocation: 'AKIAOLD', settings: SETTINGS, username: 'AKIANEW' },
      value: NEW,
    });
  });

  it('omits pending revocation for a user without other values', async () => {
    const world = createWorld({ issue: { data: { ...ISSUED, pendingEntries: [] }, ok: true } });

    await issueSecret(world.input);

    expect(readItem(world.store).metadata.pendingRevocation).toBeUndefined();
  });

  it('refuses a secret that is already stored, before the route runs', async () => {
    const world = createWorld({
      items: [applySecretMetadata(createFakeItem({ credential: 'old', id: 'id-ses', title: 'ses-key' }), {})],
    });

    const outcome = await issueSecret(world.input);

    expect(world.calls).toStrictEqual([]);
    expect(outcome).toStrictEqual({
      exitCode: 1,
      kind: 'stopped',
      message: 'The secret "ses-key" is already stored; replace its value with thor-secret rotate ses-key',
    });
  });

  it('names the account of an existing secret in the rotate command', async () => {
    const world = createWorld({
      items: [createFakeItem({ credential: 'old', id: 'id-ses', title: 'ses-key:ops' })],
    });

    const outcome = await issueSecret({ ...world.input, query: { account: 'ops', service: 'ses-key' } });

    expect(outcome).toMatchObject({ message: expect.stringContaining('thor-secret rotate ses-key --account ops') });
  });

  it.each([
    ['an issuer without a route', 'Unknown'],
    ['an issuer whose route cannot issue a first value', 'Rotating'],
  ])('refuses %s', async (_case, issuer) => {
    const world = createWorld();

    const outcome = await issueSecret({ ...world.input, issuer });

    expect(world.calls).toStrictEqual([]);
    expect(outcome).toStrictEqual({
      exitCode: 1,
      kind: 'stopped',
      message: `${issuer} does not have a route that issues a first value; create the value on the issuer's page and store it with thor-secret set or thor-secret capture`,
    });
  });

  it('plans alone under --dry-run, storing nothing', async () => {
    const world = createWorld();

    const outcome = await issueSecret({ ...world.input, dryRun: true });

    expect(world.calls).toStrictEqual(['plan']);
    expect(world.op.items).toStrictEqual([]);
    expect(outcome).toMatchObject({
      exitCode: 0,
      report: { dryRun: true, newValue: null, pendingRevocation: ['AKIAOLD'], proof: null, stored: false },
    });
  });

  it('stops at a refused plan under --dry-run', async () => {
    const world = createWorld({ plan: refuse('check-keys', 'two keys', 'failed') });

    const outcome = await issueSecret({ ...world.input, dryRun: true });

    expect(outcome).toMatchObject({ exitCode: 1, report: { failure: { reason: 'two keys', step: 'check-keys' } } });
  });

  it.each([
    ['failed', 1],
    ['backend', 3],
  ] as const)('stores nothing when the route stops with a %s failure, exiting %i', async (kind, exitCode) => {
    const world = createWorld({ issue: refuse('read-user', 'no user', kind) });

    const outcome = await issueSecret(world.input);

    expect(world.op.items).toStrictEqual([]);
    expect(outcome).toMatchObject({
      exitCode,
      report: { failure: { reason: 'no user', step: 'read-user' }, newValue: null, stored: false },
    });
  });

  it('deletes the value when the store fails, exiting 3', async () => {
    const world = createWorld({ failures: { 'item create': OP_DOWN } });

    const outcome = await issueSecret(world.input);

    expect(world.calls).toStrictEqual(['issue', 'delete AKIANEW']);
    expect(world.deleteContext?.stored.metadata).toMatchObject({ settings: SETTINGS, username: 'AKIANEW' });
    expect(outcome).toMatchObject({
      exitCode: 3,
      report: {
        failure: {
          reason: expect.stringMatching(/withheld, since it may contain the secret\.; deleted the new value AKIANEW$/),
          step: 'store',
        },
        stored: false,
      },
    });
  });

  it('deletes the item, then the value, when the proof fails', async () => {
    const world = createWorld({ prove: refuse('send-proof', 'the key could not send', 'failed') });

    const outcome = await issueSecret(world.input);

    expect(world.calls).toStrictEqual(['issue', 'prove', 'delete AKIANEW']);
    expect(world.op.items).toStrictEqual([]);
    expect(outcome).toMatchObject({
      exitCode: 1,
      report: {
        failure: {
          reason: 'the key could not send; deleted the new item and deleted the new value AKIANEW',
          step: 'send-proof',
        },
        proof: 'failed',
        stored: false,
      },
    });
  });

  it('names a value that could not be deleted after a failed proof', async () => {
    const world = createWorld({
      deleteSuccessor: refuse('delete-key', 'denied', 'failed'),
      prove: refuse('send-proof', 'the key could not send', 'failed'),
    });

    const outcome = await issueSecret(world.input);

    expect(outcome).toMatchObject({
      report: {
        failure: {
          reason:
            'the key could not send; deleted the new item and the new value AKIANEW could not be deleted (denied); delete it in Issuing',
        },
      },
    });
  });

  it('keeps the value when the item cannot be deleted after a failed proof, exiting 3', async () => {
    const world = createWorld({
      failures: { 'item delete': OP_DOWN },
      prove: refuse('send-proof', 'the key could not send', 'failed'),
    });

    const outcome = await issueSecret(world.input);

    expect(world.calls).toStrictEqual(['issue', 'prove']);
    expect(outcome).toMatchObject({
      exitCode: 3,
      report: {
        failure: {
          reason: expect.stringContaining(
            'so "ses-key" holds the new value AKIANEW, which was not deleted; delete the item in 1Password, then the value in Issuing',
          ),
        },
        proof: 'failed',
        stored: true,
      },
    });
  });

  it('keeps the value out of every outcome', async () => {
    for (const overrides of [
      {},
      { prove: refuse('send-proof', 'no', 'failed') },
      { failures: { 'item create': OP_DOWN } },
    ]) {
      const outcome = await issueSecret(createWorld(overrides).input);

      expect(JSON.stringify(outcome)).not.toContain(NEW);
    }
  });
});

// region | Helpers

/**
 * Builds a first issue of `ses-key` through the fake route `Issuing` over an empty fake vault. The route `Rotating`
 * does not issue first values.
 */
function createWorld({
  deleteSuccessor = { data: undefined, ok: true },
  failures = {},
  issue = { data: ISSUED, ok: true },
  items = [],
  plan = { data: { pendingEntries: ['AKIAOLD'] }, ok: true },
  prove = { data: undefined, ok: true },
}: {
  readonly deleteSuccessor?: RouteResult<undefined>;
  readonly failures?: FakeOpOptions['failures'];
  readonly issue?: RouteResult<IssuedValue>;
  readonly items?: FakeOpOptions['items'];
  readonly plan?: RouteResult<IssuePlan>;
  readonly prove?: RouteResult<undefined>;
} = {}) {
  const op = createFakeOp({ failures, items });
  const store: OnePasswordStore = createOnePasswordStore({
    resolveToken: () => 'ops_token',
    runOp: op.runOp,
    vault: 'work',
  });
  const calls: string[] = [];
  const observed: {
    deleteContext?: RouteContext;
    proofContext?: RouteContext;
    storedAtProof?: { credential: unknown; value: string };
  } = {};
  const unused = () => Promise.reject(new Error('not called'));
  const rotating: IssuerRoute = {
    name: 'Rotating',
    create: unused,
    deleteSuccessor: unused,
    describePending: unused,
    plan: unused,
    revoke: unused,
  };
  const issuing: IssuerRoute = {
    ...rotating,
    name: 'Issuing',
    deleteSuccessor: (successor, context) => {
      calls.push(`delete ${successor.id}`);
      observed.deleteContext = context;
      return Promise.resolve(deleteSuccessor);
    },
    firstIssue: {
      issue: () => {
        calls.push('issue');
        return Promise.resolve(issue);
      },
      plan: () => {
        calls.push('plan');
        return Promise.resolve(plan);
      },
    },
    prove: (credential, context) => {
      calls.push('prove');
      observed.proofContext = context;
      observed.storedAtProof = { credential, value: readItem(store).value };
      return Promise.resolve(prove);
    },
  };

  return {
    calls,
    get deleteContext() {
      return observed.deleteContext;
    },
    input: {
      dryRun: false,
      effects: createHarness().effects,
      issuer: 'Issuing',
      query: QUERY,
      routes: [rotating, issuing],
      settings: SETTINGS,
      store,
    },
    op,
    get proofContext() {
      return observed.proofContext;
    },
    store,
    get storedAtProof() {
      return observed.storedAtProof;
    },
  };
}

/** Reads the stored secret, failing the test when it is not stored. */
function readItem(store: OnePasswordStore) {
  const stored = store.readSecret(QUERY);
  if (stored === 'missing') throw new Error('ses-key is not stored');

  return stored;
}

/** Builds a failed step of the given kind, whose reason the issuer gave. */
function refuse(
  step: string,
  reason: string,
  kind: 'backend' | 'failed',
): { failure: { kind: typeof kind; reason: string; step: string }; ok: false } {
  return { failure: { kind, reason, step }, ok: false };
}

// endregion | Helpers
