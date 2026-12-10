import type { AwsClient, AwsFailure, AwsOutcome } from '../../clients/aws/createAwsClient.ts';
import type { VercelClient, VercelOutcome } from '../../clients/vercel/createVercelClient.ts';
import type { PendingKey, PendingKeyStore } from '../../ses/createPendingKeyStore.ts';
import type { RunEffects } from '../run.ts';

/** The secret of every key that the world creates. */
export const FAKE_SECRET = 'fake-secret-0123456789';

/** An IAM user in the world: its tags, its key IDs, and its inline policies by name. */
export interface FakeUser {
  keys: string[];
  policies: Record<string, unknown>;
  tags: Record<string, string>;
}

/** Calls that the world answers with a failure, by the name of the call. */
export interface FakeFailures {
  /** The outcome of each send from the From address, in order; once exhausted, sends succeed. */
  allowedSends?: AwsOutcome[];
  deleteAccessKey?: AwsFailure;
  otherSend?: AwsOutcome;
  redeploy?: VercelOutcome;
  setSensitiveVariable?: VercelOutcome;
  writePending?: string;
}

/** The starting state of a world. */
export interface FakeWorldSeed {
  readonly deploymentUrl?: string | undefined;
  readonly failures?: FakeFailures;
  readonly pending?: PendingKey;
  readonly users?: Record<string, FakeUser>;
}

/** A world that the effects of `provision-sender` act on, and a log of every call that changed it. */
export interface ProvisionWorld {
  readonly effects: RunEffects;
  /** One entry per call that wrote, slept, or sent, in order. */
  readonly events: string[];
  /** The pending key that the store holds. */
  readonly store: { pending: PendingKey | undefined };
  readonly users: Record<string, FakeUser>;
  readonly variables: Record<string, string>;
}

/** The path that the world's pending-key store reports. */
export const FAKE_PENDING_PATH = '/state/thor-aws/pending-keys/admin--app-ses.json';

/** Creates an in-memory world of IAM, Vercel, and the pending-key store. */
export function createProvisionWorld(seed: FakeWorldSeed = {}): ProvisionWorld {
  const failures = seed.failures ?? {};
  const allowedSends = [...(failures.allowedSends ?? [])];
  const events: string[] = [];
  const users: Record<string, FakeUser> = structuredClone(seed.users ?? {});
  const variables: Record<string, string> = {};
  let keyCount = 0;

  function findUser(user: string): FakeUser {
    const found = users[user];
    if (found === undefined) throw new Error(`Unexpected call for missing user ${user}`);
    return found;
  }

  const aws: AwsClient = {
    createAccessKey(user) {
      keyCount += 1;
      const accessKeyId = `AKIANEW${keyCount}`;
      findUser(user).keys.push(accessKeyId);
      events.push(`aws createAccessKey ${accessKeyId}`);
      return { kind: 'ok', accessKey: { accessKeyId, secretAccessKey: FAKE_SECRET } };
    },
    createUser(user, tags) {
      users[user] = { keys: [], policies: {}, tags: { ...tags } };
      events.push(`aws createUser ${user}`);
      return { kind: 'ok' };
    },
    deleteAccessKey(user, accessKeyId) {
      if (failures.deleteAccessKey !== undefined) return failures.deleteAccessKey;
      const found = findUser(user);
      found.keys = found.keys.filter((id) => id !== accessKeyId);
      events.push(`aws deleteAccessKey ${accessKeyId}`);
      return { kind: 'ok' };
    },
    getAccountId: () => ({ kind: 'ok', accountId: '123456789012' }),
    getUser(user) {
      const found = users[user];
      return found === undefined ? { kind: 'absent' } : { kind: 'found', tags: { ...found.tags } };
    },
    getUserPolicy(user, policyName) {
      const document = findUser(user).policies[policyName];
      return document === undefined ? { kind: 'absent' } : { kind: 'found', document };
    },
    listAccessKeyIds: (user) => ({ kind: 'ok', accessKeyIds: [...findUser(user).keys] }),
    putUserPolicy(user, policyName, document) {
      findUser(user).policies[policyName] = document;
      events.push(`aws putUserPolicy ${policyName}`);
      return { kind: 'ok' };
    },
    sendProofEmail({ accessKey, from }) {
      events.push(`aws sendProofEmail ${accessKey.accessKeyId} from ${from}`);
      if (from.startsWith('thor-aws-proof')) {
        return (
          failures.otherSend ?? {
            kind: 'failed',
            code: 'AccessDeniedException',
            detail: 'denied',
            isLoginFailure: false,
          }
        );
      }
      return allowedSends.shift() ?? { kind: 'ok' };
    },
    tagUser(user, tags) {
      Object.assign(findUser(user).tags, tags);
      events.push(`aws tagUser ${user}`);
      return { kind: 'ok' };
    },
  };

  const vercel: VercelClient = {
    findProductionDeployment: () =>
      seed.deploymentUrl === undefined ? { kind: 'absent' } : { kind: 'found', url: seed.deploymentUrl },
    redeploy(url) {
      if (failures.redeploy !== undefined && failures.redeploy.kind !== 'ok') return failures.redeploy;
      events.push(`vercel redeploy ${url}`);
      return { kind: 'ok', url: 'https://app-next.vercel.app' };
    },
    setSensitiveVariable({ name, project, value }) {
      if (failures.setSensitiveVariable !== undefined && failures.setSensitiveVariable.kind !== 'ok') {
        return failures.setSensitiveVariable;
      }
      variables[`${project}:${name}`] = value;
      events.push(`vercel setSensitiveVariable ${name}`);
      return { kind: 'ok' };
    },
  };

  const store: { pending: PendingKey | undefined } = { pending: seed.pending };

  const pendingKeys: PendingKeyStore = {
    delete() {
      store.pending = undefined;
      events.push('pending delete');
      return { kind: 'ok' };
    },
    read: () => (store.pending === undefined ? { kind: 'absent' } : { kind: 'found', pending: store.pending }),
    resolvePath: () => FAKE_PENDING_PATH,
    write(_profile, _user, pending) {
      if (failures.writePending !== undefined) return { kind: 'failed', detail: failures.writePending };
      store.pending = pending;
      events.push('pending write');
      return { kind: 'ok' };
    },
  };

  return {
    effects: {
      createAwsClient: () => aws,
      createVercelClient: () => vercel,
      pendingKeys,
      resolveVersion: () => '9.9.9',
      sleep: (ms: number) => {
        events.push(`sleep ${ms}`);
        return Promise.resolve();
      },
    },
    events,
    store,
    users,
    variables,
  };
}
