import type { AwsClient, AwsFailure, AwsOutcome } from '../../clients/aws/createAwsClient.ts';
import type { VariableEntry, VercelClient, VercelOutcome } from '../../clients/vercel/createVercelClient.ts';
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
  /** Leaves production on the deployment that it served before a redeploy, as an instant rollback does. */
  rolledBack?: boolean;
  /** The number of reads of the production deployment after a redeploy that still return the earlier one. */
  servingLag?: number;
  setSensitiveVariable?: VercelOutcome;
  /** Makes a write succeed without changing any entry, as though `vercel` wrote somewhere else. */
  skipEntryUpdate?: boolean;
  writePending?: string;
}

/** The starting state of a world. */
export interface FakeWorldSeed {
  readonly deploymentUrl?: string | undefined;
  readonly failures?: FakeFailures;
  readonly pending?: PendingKey;
  readonly users?: Record<string, FakeUser>;
  /** The entries of each variable, by name. */
  readonly variableEntries?: Record<string, VariableEntry[]>;
}

/** A world that the effects of `provision-sender` act on, and a log of every call that changed it. */
export interface ProvisionWorld {
  readonly effects: RunEffects;
  /** One entry per call that wrote, slept, or sent, in order. */
  readonly events: string[];
  /** The pending key that the store holds. */
  readonly store: { pending: PendingKey | undefined };
  readonly users: Record<string, FakeUser>;
  /** The entries of each variable, by name, which writes change the way that `vercel env add --force` does. */
  readonly variableEntries: Record<string, VariableEntry[]>;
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
  const variableEntries: Record<string, VariableEntry[]> = structuredClone(seed.variableEntries ?? {});
  let keyCount = 0;
  let servingUrl = seed.deploymentUrl;
  let pendingServingUrl: string | undefined;
  let lagLeft = failures.servingLag ?? 0;
  let clock = 1000;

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
    getAccessKeyLastUsed() {
      throw new Error('Unexpected call: provision-sender does not read when a key was last used');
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
    listAccessKeys() {
      throw new Error('Unexpected call: provision-sender lists key IDs alone');
    },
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
    listVariableEntries: (_project, name) => ({ kind: 'ok', entries: [...(variableEntries[name] ?? [])] }),
    findProductionDeployment() {
      if (pendingServingUrl !== undefined) {
        if (lagLeft === 0) servingUrl = pendingServingUrl;
        else lagLeft -= 1;
      }
      return servingUrl === undefined ? { kind: 'absent' } : { kind: 'found', url: servingUrl };
    },
    redeploy(url) {
      if (failures.redeploy !== undefined && failures.redeploy.kind !== 'ok') return failures.redeploy;
      events.push(`vercel redeploy ${url}`);
      if (failures.rolledBack !== true) pendingServingUrl = 'https://app-next.vercel.app';
      return { kind: 'ok', url: 'https://app-next.vercel.app' };
    },
    setSensitiveVariable({ name, project, value }) {
      if (failures.setSensitiveVariable !== undefined && failures.setSensitiveVariable.kind !== 'ok') {
        return failures.setSensitiveVariable;
      }
      variables[`${project}:${name}`] = value;
      events.push(`vercel setSensitiveVariable ${name}`);
      if (failures.skipEntryUpdate !== true) {
        clock += 1;
        const entries = variableEntries[name] ?? [];
        const updated: VariableEntry = {
          createdAt: clock,
          gitBranch: undefined,
          targets: ['production', 'preview'],
          updatedAt: clock,
        };
        // Overwrite the one entry that holds Production, as `--force` does, and leave every other entry alone.
        const index = entries.findIndex(
          (entry) => entry.gitBranch === undefined && entry.targets.includes('production'),
        );
        if (index === -1) entries.push(updated);
        else entries[index] = { ...updated, createdAt: entries[index]?.createdAt ?? clock };
        variableEntries[name] = entries;
      }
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
    variableEntries,
    variables,
  };
}
