import { describeError } from '@williamthorsen/toolbelt.errors';
import { type SecretQuery, SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';

import { selectConsumerValue } from '../consumers/parseConsumerAddress.ts';
import { type ConsumerPushOutcome, pushToConsumer } from '../consumers/pushToConsumer.ts';
import type { IssuerRoute, RouteContext, Successor } from '../issuers/issuerRoute.ts';
import type { OnePasswordStore, PushResult, StoredSecret } from '../onepassword/createOnePasswordStore.ts';
import { addPendingRevocation } from '../onepassword/pendingRevocation.ts';
import { PROGRAM_NAME } from './reportFailures.ts';
import { deleteSuccessor } from './route-steps.ts';
import type { RunEffects } from './run.ts';

/** Runs each consumer's dry-run check of the field that it receives, pushing nothing. */
export function checkConsumers(stored: StoredSecret, effects: RunEffects): ConsumerPushOutcome[] {
  const values = readFieldValues(stored);

  return stored.addresses.map((address) =>
    pushToConsumer(address, selectConsumerValue(address, values), {
      dryRun: true,
      now: effects.now,
      runCli: effects.runConsumerCli,
    }),
  );
}

/**
 * Returns the addresses of the consumers that are behind a value that their field holds. A consumer of an empty field
 * is not counted, since no push can make it current.
 */
export function findBehindConsumers(stored: StoredSecret): string[] {
  const values = readFieldValues(stored);

  return stored.consumers
    .filter(({ address, behind }) => behind && selectConsumerValue(address, values) !== undefined)
    .map(({ address }) => address);
}

/**
 * Pushes the stored secret to its consumers, returning the push, `undefined` when the secret is no longer stored, or,
 * when 1Password fails, the reason with the push that recovers.
 */
export function pushStoredSecret(
  query: SecretQuery,
  store: OnePasswordStore,
  effects: RunEffects,
): PushResult | string | undefined {
  try {
    const pushed = store.pushToConsumers(query, (consumers) =>
      consumers.map(({ address, value }) =>
        pushToConsumer(address, value, { dryRun: false, now: effects.now, runCli: effects.runConsumerCli }),
      ),
    );
    return pushed === 'missing' ? undefined : pushed;
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;

    const account = query.account === undefined ? '' : ` --account ${query.account}`;
    return `${describeError(error)}; the new token is stored, so run ${PROGRAM_NAME} rotate ${query.service}${account} again, which resumes with it, before revoking the old token`;
  }
}

/**
 * Stores the successor with its expiry, its username, and the replaced value's entry, returning `undefined`, or,
 * when 1Password fails, the reason, after deleting the successor so that the old value stays in force.
 */
export async function storeSuccessor({
  context,
  query,
  route,
  store,
  stored,
  successor,
  withSecret,
}: {
  readonly context: RouteContext;
  readonly query: SecretQuery;
  readonly route: IssuerRoute;
  readonly store: OnePasswordStore;
  readonly stored: StoredSecret;
  readonly successor: Successor;
  readonly withSecret: string | undefined;
}): Promise<string | undefined> {
  try {
    store.setSecret(query, successor.value, {
      ...(successor.expiresOn !== undefined && { expiresOn: successor.expiresOn }),
      pendingRevocation: addPendingRevocation(stored.metadata.pendingRevocation, successor.pendingEntry),
      ...(withSecret !== undefined && { rotatedWith: withSecret }),
      ...(successor.username !== undefined && { username: successor.username }),
    });
    return undefined;
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;

    return `${describeError(error)}; ${await deleteSuccessor(route, successor, context, 'token')}`;
  }
}

// region | Helpers

/** Returns the values of the fields that a consumer can receive. */
function readFieldValues(stored: StoredSecret): { credential: string; username: string | undefined } {
  return { credential: stored.value, username: stored.metadata.username };
}

// endregion | Helpers
