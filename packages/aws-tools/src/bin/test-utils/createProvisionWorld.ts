import type { AwsClient } from '../../clients/aws/createAwsClient.ts';
import type { RunEffects } from '../run.ts';

/** An IAM user in the world: its tags and its inline policies by name. */
export interface FakeUser {
  policies: Record<string, unknown>;
  tags: Record<string, string>;
}

/** The starting state of a world. */
export interface FakeWorldSeed {
  readonly users?: Record<string, FakeUser>;
}

/** A world of IAM users that the effects of `provision-sender` act on, and a log of every call that changed it. */
export interface ProvisionWorld {
  readonly effects: RunEffects;
  /** One entry per call that wrote, in order. */
  readonly events: string[];
  readonly users: Record<string, FakeUser>;
}

/** Creates an in-memory world of IAM users, whose client fails the test on any call that touches a key. */
export function createProvisionWorld(seed: FakeWorldSeed = {}): ProvisionWorld {
  const events: string[] = [];
  const users: Record<string, FakeUser> = structuredClone(seed.users ?? {});

  function findUser(user: string): FakeUser {
    const found = users[user];
    if (found === undefined) throw new Error(`Unexpected call for missing user ${user}`);
    return found;
  }

  const aws: AwsClient = {
    createAccessKey: rejectKeyCall,
    createUser(user, tags) {
      users[user] = { policies: {}, tags: { ...tags } };
      events.push(`aws createUser ${user}`);
      return { kind: 'ok' };
    },
    deleteAccessKey: rejectKeyCall,
    getAccessKeyLastUsed: rejectKeyCall,
    getAccountId: () => ({ kind: 'ok', accountId: '123456789012' }),
    getUser(user) {
      const found = users[user];
      return found === undefined ? { kind: 'absent' } : { kind: 'found', tags: { ...found.tags } };
    },
    getUserPolicy(user, policyName) {
      const document = findUser(user).policies[policyName];
      return document === undefined ? { kind: 'absent' } : { kind: 'found', document };
    },
    listAccessKeys: rejectKeyCall,
    putUserPolicy(user, policyName, document) {
      findUser(user).policies[policyName] = document;
      events.push(`aws putUserPolicy ${policyName}`);
      return { kind: 'ok' };
    },
    sendProofEmail: rejectKeyCall,
    tagUser(user, tags) {
      Object.assign(findUser(user).tags, tags);
      events.push(`aws tagUser ${user}`);
      return { kind: 'ok' };
    },
  };

  return {
    effects: { createAwsClient: () => aws, resolveVersion: () => '9.9.9' },
    events,
    users,
  };
}

// region | Helpers

/** Fails the test: `provision-sender` never calls a method that touches an access key. */
function rejectKeyCall(): never {
  throw new Error('Unexpected call: provision-sender does not touch access keys');
}

// endregion | Helpers
