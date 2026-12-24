import { SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';
import { describe, expect, it } from 'vitest';

import { createFakeConsumerClis, type FakeConsumerClis } from '../../consumers/test-utils/createFakeConsumerClis.ts';
import type { Credential, IssuerRoute, RouteResult } from '../../issuers/issuerRoute.ts';
import { createOnePasswordStore, type OnePasswordStore } from '../../onepassword/createOnePasswordStore.ts';
import { applySecretMetadata } from '../../onepassword/secretMetadata.ts';
import { createFakeItem, createFakeOp, type FakeOp } from '../../onepassword/test-utils/createFakeOp.ts';
import { createPushRecord } from '../../onepassword/test-utils/createPushRecord.ts';
import { rotateSecret } from '../rotateSecret.ts';
import { createHarness } from '../test-utils/createHarness.ts';

const OLD = 'OLD-SECRET-a1b2';
const NEW = 'NEW-SECRET-c3d4';
const QUERY = { service: 'ses-key' };
const SES_CONSUMER = 'github:owner/repo/SES_SECRET';
const SELECTION = { backend: '1password', vault: 'work' } as const;
const PREVIOUS_METADATA = {
  expiresOn: '2027-01-01',
  issuer: 'Proven',
  pendingRevocation: 'key_older',
  settings: { profile: 'admin', user: 'app-ses' },
  username: 'AKIAOLD',
};

describe(rotateSecret, () => {
  it('proves the successor after storing it and before pushing it to any consumer', async () => {
    const world = createWorld();

    const outcome = await rotateSecret(world.input);

    expect(world.route.calls).toStrictEqual(['create', 'prove']);
    expect(world.storedAtProof).toStrictEqual({
      consumerCalls: 0,
      credential: { username: 'AKIANEW', value: NEW },
      value: NEW,
    });
    expect(world.clis.calls.length).toBeGreaterThan(0);
    expect(outcome).toMatchObject({ exitCode: 0, report: { proof: 'proved', stored: true } });
    expect(readItem(world.store)).toMatchObject({
      metadata: { pendingRevocation: 'key_older,key_old', username: 'AKIANEW' },
      value: NEW,
    });
  });

  it('restores the item and deletes the successor when the proof fails, pushing nothing', async () => {
    const world = createWorld({ prove: refuse('send-proof', 'the key could not send') });

    const outcome = await rotateSecret(world.input);

    expect(world.route.calls).toStrictEqual(['create', 'prove', 'delete key_new']);
    expect(world.clis.calls).toStrictEqual([]);
    expect(readItem(world.store)).toMatchObject({ metadata: PREVIOUS_METADATA, value: OLD });
    expect(outcome).toMatchObject({
      exitCode: 1,
      report: {
        failure: {
          reason: 'the key could not send; restored the previous value and deleted the new token key_new',
          step: 'send-proof',
        },
        proof: 'failed',
        stored: false,
      },
    });
  });

  it('pushes the secret and the key ID to one project, redeploying it once', async () => {
    const world = createWorld({
      consumers: [
        { address: 'vercel:team/web/SES_SECRET_ACCESS_KEY', record: createPushRecord(OLD) },
        { address: 'vercel:team/web/SES_ACCESS_KEY_ID#username', record: createPushRecord('AKIAOLD') },
      ],
    });

    const outcome = await rotateSecret(world.input);

    expect(outcome).toMatchObject({ exitCode: 0 });
    const writes = world.clis.calls.filter(({ args }) => args[0] === 'env' && args[1] === 'add');
    expect(writes.map(({ args, stdin }) => [args[2], stdin])).toStrictEqual([
      ['SES_SECRET_ACCESS_KEY', NEW],
      ['SES_ACCESS_KEY_ID', 'AKIANEW'],
    ]);
    expect(world.clis.redeploys).toStrictEqual(['team/web']);
  });

  it('names a successor that could not be deleted after a failed proof', async () => {
    const world = createWorld({
      deleteSuccessor: refuse('delete', 'the issuer is down'),
      prove: refuse('send-proof', 'the key could not send'),
    });

    const outcome = await rotateSecret(world.input);

    expect(readItem(world.store)).toMatchObject({ value: OLD });
    expect(outcome).toMatchObject({
      report: {
        failure: {
          reason:
            'the key could not send; restored the previous value and the new token key_new could not be deleted (the issuer is down); delete it in Proven',
        },
      },
    });
  });

  it('keeps a successor whose restore failed, and exits 3', async () => {
    const world = createWorld({ prove: refuse('send-proof', 'the key could not send'), restoreFails: true });

    const outcome = await rotateSecret(world.input);

    expect(world.route.calls).toStrictEqual(['create', 'prove']);
    expect(world.clis.calls).toStrictEqual([]);
    expect(outcome).toMatchObject({ exitCode: 3, report: { proof: 'failed', stored: true } });
    expect(outcome.kind === 'reported' ? outcome.report.failure?.reason : '').toContain(
      'the previous value could not be restored (1Password: down), so "ses-key" holds the new token key_new, which was not deleted',
    );
  });

  it('never proves under --dry-run', async () => {
    const world = createWorld();

    const outcome = await rotateSecret({ ...world.input, dryRun: true });

    expect(world.route.calls).toStrictEqual(['plan']);
    expect(outcome).toMatchObject({ report: { pendingRevocation: 'key_old', proof: null, resumed: false } });
  });

  it('resumes with the stored value while a consumer is behind it, creating nothing', async () => {
    const world = createWorld({ consumers: [{ address: SES_CONSUMER, record: '' }] });

    const outcome = await rotateSecret(world.input);

    expect(world.route.calls).toStrictEqual(['prove']);
    expect(world.storedAtProof.credential).toStrictEqual({ username: 'AKIAOLD', value: OLD });
    expect(readItem(world.store)).toMatchObject({ metadata: PREVIOUS_METADATA, value: OLD });
    expect(outcome).toMatchObject({
      exitCode: 0,
      report: {
        behind: [SES_CONSUMER],
        newToken: null,
        pendingRevocation: 'key_older',
        proof: 'proved',
        resumed: true,
        stored: false,
      },
    });
  });

  it('pushes every consumer in a resume, including those that are current', async () => {
    const world = createWorld({
      consumers: [
        { address: SES_CONSUMER, record: createPushRecord(OLD) },
        { address: 'github:owner/other/SES_SECRET', record: '' },
      ],
    });

    const outcome = await rotateSecret(world.input);

    expect(outcome).toMatchObject({
      report: {
        behind: ['github:owner/other/SES_SECRET'],
        consumers: [
          { address: SES_CONSUMER, status: 'pushed' },
          { address: 'github:owner/other/SES_SECRET', status: 'pushed' },
        ],
      },
    });
  });

  it('changes nothing when the proof fails in a resume', async () => {
    const world = createWorld({
      consumers: [{ address: SES_CONSUMER, record: '' }],
      prove: refuse('send-proof', 'the key could not send'),
    });

    const outcome = await rotateSecret(world.input);

    expect(world.route.calls).toStrictEqual(['prove']);
    expect(world.clis.calls).toStrictEqual([]);
    expect(readItem(world.store)).toMatchObject({ metadata: PREVIOUS_METADATA, value: OLD });
    expect(outcome).toMatchObject({
      exitCode: 1,
      report: { failure: { reason: 'the key could not send', step: 'send-proof' }, proof: 'failed', stored: false },
    });
  });

  it('neither plans nor proves a resume under --dry-run', async () => {
    const world = createWorld({ consumers: [{ address: SES_CONSUMER, record: '' }] });

    const outcome = await rotateSecret({ ...world.input, dryRun: true });

    expect(world.route.calls).toStrictEqual([]);
    expect(outcome).toMatchObject({ exitCode: 0, report: { proof: null, resumed: true } });
  });
});

// region | Helpers

/**
 * Builds a rotation of `ses-key`, whose issuer is the fake route `Proven`, over a fake vault and a fake `gh`, by
 * default with one GitHub consumer that is current.
 */
function createWorld({
  consumers = [{ address: SES_CONSUMER, record: createPushRecord(OLD) }],
  deleteSuccessor = { data: undefined, ok: true },
  prove = { data: undefined, ok: true },
  restoreFails = false,
}: {
  readonly consumers?: ReadonlyArray<{ address: string; record: string }>;
  readonly deleteSuccessor?: RouteResult<undefined>;
  readonly prove?: RouteResult<undefined>;
  readonly restoreFails?: boolean;
} = {}) {
  const op: FakeOp = createFakeOp({
    items: [
      applySecretMetadata(
        createFakeItem({
          consumers,
          credential: OLD,
          id: 'id-ses',
          title: 'ses-key',
        }),
        PREVIOUS_METADATA,
      ),
    ],
  });
  const opened = createOnePasswordStore({ resolveToken: () => 'ops_token', runOp: op.runOp, vault: 'work' });
  const store: OnePasswordStore = restoreFails
    ? {
        ...opened,
        restoreSecret: () => {
          throw new SecretStoreError('1Password: down');
        },
      }
    : opened;
  const clis: FakeConsumerClis = createFakeConsumerClis();
  const calls: string[] = [];
  const storedAtProof: { consumerCalls?: number; credential?: Credential; value?: string } = {};
  const route: IssuerRoute = {
    name: 'Proven',
    create: () => {
      calls.push('create');
      return Promise.resolve({
        data: { id: 'key_new', pendingEntry: 'key_old', username: 'AKIANEW', value: NEW },
        ok: true,
      });
    },
    deleteSuccessor: (successor) => {
      calls.push(`delete ${successor.id}`);
      return Promise.resolve(deleteSuccessor);
    },
    describePending: () => Promise.reject(new Error('not called')),
    plan: () => {
      calls.push('plan');
      return Promise.resolve({ data: { pendingEntry: 'key_old' }, ok: true });
    },
    prove: (credential) => {
      calls.push('prove');
      storedAtProof.credential = credential;
      storedAtProof.consumerCalls = clis.calls.length;
      storedAtProof.value = readItem(opened).value;
      return Promise.resolve(prove);
    },
    revoke: () => Promise.reject(new Error('not called')),
  };
  const harness = createHarness();

  return {
    clis,
    input: {
      dryRun: false,
      effects: { ...harness.effects, runConsumerCli: clis.runCli },
      query: QUERY,
      routes: [route],
      selection: SELECTION,
      store,
      withQuery: undefined,
    },
    route: { calls },
    store: opened,
    storedAtProof,
  };
}

/** Reads the stored secret, failing the test when it is not stored. */
function readItem(store: OnePasswordStore) {
  const stored = store.readSecret(QUERY);
  if (stored === 'missing') throw new Error('ses-key is not stored');

  return stored;
}

/** Builds a failed step whose reason the issuer gave. */
function refuse(step: string, reason: string): RouteResult<undefined> {
  return { failure: { kind: 'failed', reason, step }, ok: false };
}

// endregion | Helpers
