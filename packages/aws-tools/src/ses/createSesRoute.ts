import {
  type AccessKeyListing,
  type AwsClient,
  type AwsFailure,
  createAwsClient,
} from '../clients/aws/createAwsClient.ts';
import { describeAwsFailure } from '../clients/aws/describeAwsFailure.ts';
import type {
  Credential,
  IssueContext,
  IssuedValue,
  IssuePlan,
  IssuerRoute,
  PendingEntry,
  RouteContext,
  RouteFailure,
  RouteResult,
  StoredMetadata,
  Successor,
} from './issuerShapes.ts';
import { proveSendingKey } from './proveSendingKey.ts';
import { resolveIdentity } from './resolveIdentity.ts';

/** The issuer's name, which an SES item's `issuer` metadata names. */
export const SES_ROUTE_NAME = 'AWS SES';

/** The settings that an SES item must record; `identity` is optional and defaults to the domain of `from`. */
export const REQUIRED_SES_SETTINGS = ['profile', 'user', 'region', 'from'] as const;

/**
 * Creates the route for an IAM user's SES sending keys. Each step reaches AWS through `aws` under the item's
 * `profile` and `region` settings, so the route does not use a creating secret. The item stores the key's secret as
 * its value and the key's ID as its username.
 */
export function createSesRoute({
  createAwsClient: createClient = (options) => createAwsClient({ ...options, env }),
  env,
}: SesRouteOptions): IssuerRoute {
  /** Reads the item's settings and stored key ID, and checks the user's keys before a creation. */
  function plan(context: RouteContext): RouteResult<{ readonly pendingEntry: string; readonly target: SesTarget }> {
    const target = readTarget(context, createClient);
    if (!target.ok) return target;

    const listed = target.data.aws.listAccessKeys(target.data.user);
    if (listed.kind !== 'ok')
      return fail('list-keys', `list the keys of user ${target.data.user}`, listed, target.data);
    const problem = findKeyProblem(listed.accessKeys, target.data, context);
    if (problem !== undefined) return { failure: { kind: 'failed', reason: problem, step: 'check-keys' }, ok: false };

    return { data: { pendingEntry: target.data.storedKeyId, target: target.data }, ok: true };
  }

  /** Proves that a new key may send from the from setting and from no other address on the identity. */
  async function prove(credential: Credential, context: RouteContext): Promise<RouteResult<undefined>> {
    const target = readTarget(context, createClient);
    if (!target.ok) return target;
    if (credential.username === undefined) {
      return {
        failure: { kind: 'failed', reason: 'the credential does not include its key ID', step: 'prove' },
        ok: false,
      };
    }

    const { aws, from, identity } = target.data;
    const proof = await proveSendingKey(
      aws,
      { accessKeyId: credential.username, secretAccessKey: credential.value },
      { from, identity },
      context.effects.sleep,
    );

    return proof.kind === 'proved'
      ? { data: undefined, ok: true }
      : { failure: { kind: 'failed', reason: proof.reason, step: 'prove' }, ok: false };
  }

  /**
   * Reads the settings of an item to create and checks its user's keys: The user must exist, and must hold fewer than
   * two keys, each of which the new item records as pending revocation.
   */
  function planIssue(context: IssueContext): RouteResult<IssuePlan & { readonly target: SesSettings }> {
    const target = readSettings(context.secret, context.settings, ISSUE_SETTINGS_HINT, createClient);
    if (!target.ok) return target;

    const { aws, user } = target.data;
    const found = aws.getUser(user);
    if (found.kind === 'absent') {
      return {
        failure: {
          kind: 'failed',
          reason: `user ${user} does not exist; create it with thor-aws ses provision-sender`,
          step: 'read-user',
        },
        ok: false,
      };
    }
    if (found.kind !== 'found') return fail('read-user', `read user ${user}`, found, target.data);

    const listed = aws.listAccessKeys(user);
    if (listed.kind !== 'ok') return fail('list-keys', `list the keys of user ${user}`, listed, target.data);
    const ids = listed.accessKeys.map((key) => key.accessKeyId);
    if (ids.length >= 2) {
      return {
        failure: {
          kind: 'failed',
          reason:
            `user ${user} already holds two keys, ${ids.join(' and ')}, the most that IAM allows; ` +
            'delete the key that no app uses, then run the command again',
          step: 'check-keys',
        },
        ok: false,
      };
    }

    return { data: { pendingEntries: ids, target: target.data }, ok: true };
  }

  // The steps run `aws` synchronously, and the route's interface returns promises.
  const steps = {
    create(context: RouteContext): RouteResult<Successor> {
      const planned = plan(context);
      if (!planned.ok) return planned;

      const { pendingEntry, target } = planned.data;
      const created = target.aws.createAccessKey(target.user);
      if (created.kind !== 'ok') return fail('create-key', `create a key for user ${target.user}`, created, target);

      const { accessKeyId, secretAccessKey } = created.accessKey;
      return {
        data: { id: accessKeyId, pendingEntry, username: accessKeyId, value: secretAccessKey },
        ok: true,
      };
    },

    deleteSuccessor(successor: Successor, context: RouteContext): RouteResult<undefined> {
      const target = readTarget(context, createClient);
      if (!target.ok) return target;

      const deleted = target.data.aws.deleteAccessKey(target.data.user, successor.id);
      return deleted.kind === 'ok'
        ? { data: undefined, ok: true }
        : fail('delete-key', `delete key ${successor.id}`, deleted, target.data);
    },

    describePending(entries: readonly string[], context: RouteContext): RouteResult<PendingEntry[]> {
      const target = readTarget(context, createClient);
      if (!target.ok) return target;

      const { aws, user } = target.data;
      const listed = aws.listAccessKeys(user);
      if (listed.kind !== 'ok') return fail('list-keys', `list the keys of user ${user}`, listed, target.data);

      const described: PendingEntry[] = [];
      for (const id of entries) {
        const key = listed.accessKeys.find((listing) => listing.accessKeyId === id);
        if (key === undefined) {
          described.push(describeGone(id));
          continue;
        }

        const lastUsed = aws.getAccessKeyLastUsed(id);
        if (lastUsed.kind === 'absent') {
          described.push(describeGone(id));
          continue;
        }
        if (lastUsed.kind !== 'ok')
          return fail('read-last-use', `read when key ${id} was last used`, lastUsed, target.data);
        described.push({
          createdOn: formatDate(key.createdAt),
          expiresOn: null,
          id,
          lastUsedOn: lastUsed.lastUsedAt === undefined ? null : formatDate(lastUsed.lastUsedAt),
          name: null,
          status: 'pending',
        });
      }

      return { data: described, ok: true };
    },

    issue(context: IssueContext): RouteResult<IssuedValue> {
      const planned = planIssue(context);
      if (!planned.ok) return planned;

      const { pendingEntries, target } = planned.data;
      const created = target.aws.createAccessKey(target.user);
      if (created.kind !== 'ok') return fail('create-key', `create a key for user ${target.user}`, created, target);

      const { accessKeyId, secretAccessKey } = created.accessKey;
      return { data: { id: accessKeyId, pendingEntries, username: accessKeyId, value: secretAccessKey }, ok: true };
    },

    plan(context: RouteContext): RouteResult<{ readonly pendingEntry: string }> {
      const planned = plan(context);

      return planned.ok ? { data: { pendingEntry: planned.data.pendingEntry }, ok: true } : planned;
    },

    planIssue(context: IssueContext): RouteResult<IssuePlan> {
      const planned = planIssue(context);

      return planned.ok ? { data: { pendingEntries: planned.data.pendingEntries }, ok: true } : planned;
    },

    revoke(entry: string, context: RouteContext): RouteResult<'gone' | 'revoked'> {
      const target = readTarget(context, createClient);
      if (!target.ok) return target;

      const { aws, storedKeyId, user } = target.data;
      if (entry === storedKeyId) {
        return {
          failure: {
            kind: 'failed',
            reason: `key ${entry} is the one that "${context.secret}" stores`,
            step: 'check-key',
          },
          ok: false,
        };
      }

      const listed = aws.listAccessKeys(user);
      if (listed.kind !== 'ok') return fail('list-keys', `list the keys of user ${user}`, listed, target.data);
      if (listed.accessKeys.every((key) => key.accessKeyId !== entry)) return { data: 'gone', ok: true };

      const deleted = aws.deleteAccessKey(user, entry);
      return deleted.kind === 'ok'
        ? { data: 'revoked', ok: true }
        : fail('delete-key', `delete key ${entry}`, deleted, target.data);
    },
  };

  return {
    name: SES_ROUTE_NAME,
    create: (context) => Promise.resolve(steps.create(context)),
    deleteSuccessor: (successor, context) => Promise.resolve(steps.deleteSuccessor(successor, context)),
    describePending: (entries, context) => Promise.resolve(steps.describePending(entries, context)),
    firstIssue: {
      issue: (context) => Promise.resolve(steps.issue(context)),
      plan: (context) => Promise.resolve(steps.planIssue(context)),
    },
    plan: (context) => Promise.resolve(steps.plan(context)),
    prove,
    revoke: (entry, context) => Promise.resolve(steps.revoke(entry, context)),
  };
}

/** What `createSesRoute` takes: the environment in which `aws` runs, whose `PATH` must contain it. */
export interface SesRouteOptions {
  /** Creates the client for the profile and region that an item's settings name; tests pass a fake. */
  readonly createAwsClient?: (options: { readonly profile: string; readonly region: string }) => AwsClient;
  readonly env: NodeJS.ProcessEnv;
}

// region | Helpers

// How a refusal of a first issue names a missing setting.
const ISSUE_SETTINGS_HINT = '; pass each with --setting <name>=<value>';

// How a refusal of a step on a stored item names a missing setting.
const STORED_SETTINGS_HINT = ' in its Settings section';

// The detail with which `aws` reports that it could not reach a service endpoint.
const UNREACHABLE_PATTERN = /Could not connect to the endpoint URL/;

/** The settings of an SES item, with a client for its profile and region. */
interface SesSettings {
  readonly aws: AwsClient;
  readonly from: string;
  readonly identity: string;
  readonly profile: string;
  readonly user: string;
}

/** The settings and stored key of an SES item, with a client for its profile and region. */
interface SesTarget extends SesSettings {
  readonly storedKeyId: string;
}

/** Describes an entry that IAM no longer lists. */
function describeGone(id: string): PendingEntry {
  return { createdOn: null, expiresOn: null, id, lastUsedOn: null, name: null, status: 'gone' };
}

/** Returns a route failure for a failed `aws` call, which is `backend` when AWS could not be used. */
function fail(
  step: string,
  action: string,
  failure: AwsFailure,
  { profile }: { readonly profile: string },
): { readonly failure: RouteFailure; readonly ok: false } {
  const unusable = failure.kind === 'missing' || failure.isLoginFailure || UNREACHABLE_PATTERN.test(failure.detail);

  return {
    failure: { kind: unusable ? 'backend' : 'failed', reason: describeAwsFailure(action, failure, profile), step },
    ok: false,
  };
}

/**
 * Returns why the user's keys rule out a creation: a key that the item neither stores nor records as pending
 * revocation, or two keys, the most that IAM allows, of which the pending ones must be revoked first.
 */
function findKeyProblem(
  keys: readonly AccessKeyListing[],
  { storedKeyId, user }: SesTarget,
  { secret, stored }: RouteContext,
): string | undefined {
  const pending = parsePending(stored.metadata);
  const ids = keys.map((key) => key.accessKeyId);
  const unknown = ids.filter((id) => id !== storedKeyId && !pending.includes(id));
  if (unknown.length > 0) {
    return (
      `user ${user} holds ${unknown.length === 1 ? 'key' : 'keys'} ${unknown.join(', ')}, which "${secret}" ` +
      'neither stores nor records as pending revocation; delete the key that no app uses, then run the command again'
    );
  }
  if (ids.length < 2) return undefined;

  const commands = ids.filter((id) => pending.includes(id)).map((id) => `thor-secret revoke ${secret} --confirm ${id}`);
  return (
    `user ${user} already holds two keys, the most that IAM allows; ` +
    `revoke the pending one first: ${commands.join('; ')}`
  );
}

/** Formats an ISO 8601 time as its UTC date, `YYYY-MM-DD`. */
function formatDate(time: string): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Returns the IDs that the item records as pending revocation. */
function parsePending({ pendingRevocation }: StoredMetadata): string[] {
  return (pendingRevocation ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}

/**
 * Reads an item's settings, failing at `read-settings` with each one that is missing or invalid; `hint` follows the
 * names of the missing ones.
 */
function readSettings(
  secret: string,
  settings: Readonly<Record<string, string>>,
  hint: string,
  createClient: NonNullable<SesRouteOptions['createAwsClient']>,
): RouteResult<SesSettings> {
  const missing = REQUIRED_SES_SETTINGS.filter((name) => (settings[name] ?? '') === '');
  if (missing.length > 0) {
    const noun = missing.length === 1 ? 'setting' : 'settings';
    return refuseSettings(`"${secret}" lacks the ${noun} ${missing.join(', ')}${hint}`);
  }
  const { from = '', profile = '', region = '', user = '' } = settings;

  const resolved = resolveIdentity({ from, identity: settings['identity'] }, (field) => `the ${field} setting`);
  if (!resolved.ok) return refuseSettings(resolved.problem);

  return {
    data: { aws: createClient({ profile, region }), from, identity: resolved.identity, profile, user },
    ok: true,
  };
}

/** Reads a stored item's settings and key ID, failing at `read-settings` with each one that is missing or invalid. */
function readTarget(
  { secret, stored }: RouteContext,
  createClient: NonNullable<SesRouteOptions['createAwsClient']>,
): RouteResult<SesTarget> {
  const storedKeyId = stored.metadata.username;
  const settings = readSettings(secret, stored.metadata.settings ?? {}, STORED_SETTINGS_HINT, createClient);
  if (!settings.ok) return settings;
  if (storedKeyId === undefined) return refuseSettings(`"${secret}" does not record its key's ID as its username`);

  return { data: { ...settings.data, storedKeyId }, ok: true };
}

/** Returns a failure at `read-settings`. */
function refuseSettings(reason: string): { readonly failure: RouteFailure; readonly ok: false } {
  return { failure: { kind: 'failed', reason, step: 'read-settings' }, ok: false };
}

// endregion | Helpers
