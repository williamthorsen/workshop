import { describeError } from '@williamthorsen/toolbelt.errors';
import { type SecretQuery, SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';

import { selectConsumerValue } from '../consumers/parseConsumerAddress.ts';
import { type ConsumerPushOutcome, pushToConsumer } from '../consumers/pushToConsumer.ts';
import { type DeploymentOutcome, takeEffect } from '../consumers/takeEffect.ts';
import { findIssuerRoute } from '../issuers/findIssuerRoute.ts';
import type { IssuerRoute, RouteContext, RouteFailure, Successor } from '../issuers/issuerRoute.ts';
import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import type { OnePasswordStore, PushResult, StoredSecret } from '../onepassword/createOnePasswordStore.ts';
import { addPendingRevocation, parsePendingRevocation } from '../onepassword/pendingRevocation.ts';
import { buildQuery } from './buildQuery.ts';
import type { RotateReport } from './renderRotateResult.ts';
import { EXIT_BACKEND, EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME } from './reportFailures.ts';
import type { StoreSelection } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

/** The secret whose token authenticates a request to the issuer, or the title of one that is not stored. */
export type CreatingSecret =
  | { readonly kind: 'found'; readonly secret: string; readonly stored: StoredSecret }
  | { readonly kind: 'missing'; readonly secret: string };

/** Parses `<service>[:<account>]` into the query that names a stored secret. */
export function parseSecretAddress(address: string, selection: StoreSelection): SecretQuery {
  const colon = address.indexOf(':');

  return colon === -1
    ? buildQuery(address, undefined, selection)
    : buildQuery(address.slice(0, colon), address.slice(colon + 1), selection);
}

/**
 * Resolves the secret whose token authenticates a request to the issuer on behalf of `stored`: the one that `--with`
 * names, the one that the item records as `rotated with`, or the secret itself. A creating secret that is not stored
 * is returned by its title alone, for each caller to word its own stop.
 */
export function resolveCreatingSecret({
  query,
  selection,
  store,
  stored,
  withQuery,
}: {
  readonly query: SecretQuery;
  readonly selection: StoreSelection;
  readonly store: OnePasswordStore;
  readonly stored: StoredSecret;
  readonly withQuery: SecretQuery | undefined;
}): CreatingSecret {
  const { rotatedWith } = stored.metadata;
  const creatingQuery = withQuery ?? (rotatedWith === undefined ? query : parseSecretAddress(rotatedWith, selection));
  const secret = buildItemTitle(creatingQuery);
  const creating = secret === buildItemTitle(query) ? stored : store.readSecret(creatingQuery);

  return creating === 'missing' ? { kind: 'missing', secret } : { kind: 'found', secret, stored: creating };
}

/** What `rotateSecret` takes. */
export interface RotateInput {
  readonly dryRun: boolean;
  readonly effects: RunEffects;
  readonly query: SecretQuery;
  /** The issuers whose API creates a successor without a person. */
  readonly routes: readonly IssuerRoute[];
  readonly selection: StoreSelection;
  readonly store: OnePasswordStore;
  readonly withQuery: SecretQuery | undefined;
}

/**
 * Runs a rotation's steps in order and returns its report: create, store, prove, push, and redeploy. A step that
 * fails stops the steps after it, except that a failed consumer does not stop the others or the redeploys of the
 * projects that were pushed. A failed proof restores the item's previous value before it deletes the successor.
 * While a consumer is behind the stored value, the run resumes instead: it proves, pushes, and redeploys the stored
 * value, and creates nothing.
 */
export async function rotateSecret({
  dryRun,
  effects,
  query,
  routes,
  selection,
  store,
  withQuery,
}: RotateInput): Promise<RotateOutcome> {
  const secret = buildItemTitle(query);
  const stored = store.readSecret(query);
  if (stored === 'missing') return stop(EXIT_NO_RESULT, `The secret "${secret}" is not stored.`);

  const { issuer, renewalUrl } = stored.metadata;
  const missingRoute = describeMissingRoute(routes, query, issuer, renewalUrl);
  const route = findIssuerRoute(routes, issuer);
  if (missingRoute !== undefined || issuer === undefined || route === undefined) {
    return stop(EXIT_NO_RESULT, missingRoute ?? '');
  }

  const resolved = resolveCreatingSecret({ query, selection, store, stored, withQuery });
  const creatingSecret = resolved.secret;
  if (resolved.kind === 'missing') {
    return stop(EXIT_NO_RESULT, `The creating secret "${creatingSecret}" is not stored.`);
  }
  const creating = resolved.stored;

  const behind = findBehindConsumers(stored);
  const report: RotateDraft = {
    behind,
    consumers: [],
    creatingSecret,
    deployments: [],
    dryRun,
    failure: null,
    issuer,
    newToken: null,
    pendingRevocation: null,
    proof: null,
    resumed: behind.length > 0,
    secret,
    stored: false,
  };
  const context: RouteContext = {
    creatingValue: creating.value,
    effects: { now: effects.now, sleep: effects.sleep },
    secret,
    stored: { metadata: stored.metadata, value: stored.value },
  };

  if (report.resumed) return resumeRotation({ context, effects, query, report, route, store, stored });
  if (dryRun) return checkRotation(report, route, context, stored, effects);

  const created = await route.create(context);
  if (!created.ok) return failRoute(report, route, created.failure);
  const successor = created.data;
  report.newToken = { expiresOn: successor.expiresOn ?? null, id: successor.id };

  const storeFailure = await storeSuccessor({
    context,
    query,
    route,
    store,
    stored,
    successor,
    withSecret: withQuery === undefined ? undefined : creatingSecret,
  });
  if (storeFailure !== undefined) return failAt(report, 'store', storeFailure, EXIT_BACKEND);
  report.stored = true;
  report.pendingRevocation = successor.pendingEntry;

  if (route.prove !== undefined) {
    const credential = {
      value: successor.value,
      ...(successor.username !== undefined && { username: successor.username }),
    };
    const proved = await route.prove(credential, context);
    if (!proved.ok)
      return undoUnprovedSuccessor({
        context,
        failure: proved.failure,
        query,
        report,
        route,
        store,
        stored,
        successor,
      });
    report.proof = 'proved';
  }

  return pushAndRedeploy(report, query, store, effects);
}

// region | Helpers

/** Runs each consumer's dry-run check of the field that it receives, pushing nothing. */
function checkConsumers(stored: StoredSecret, effects: RunEffects): ConsumerPushOutcome[] {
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
 * Runs a dry run's reads and checks, the successor route's and each consumer's, and returns its report. Nothing is
 * created, stored, pushed, or redeployed.
 */
async function checkRotation(
  report: RotateDraft,
  route: IssuerRoute,
  context: RouteContext,
  stored: StoredSecret,
  effects: RunEffects,
): Promise<RotateOutcome> {
  const plan = await route.plan(context);
  if (!plan.ok) return failRoute(report, route, plan.failure);

  report.pendingRevocation = plan.data.pendingEntry;
  report.consumers = checkConsumers(stored, effects);
  return finish(report);
}

/** Deletes a successor, returning what happened, for the reason of the failure that required it. */
async function deleteSuccessor(route: IssuerRoute, successor: Successor, context: RouteContext): Promise<string> {
  const deleted = await route.deleteSuccessor(successor, context);

  return deleted.ok
    ? `deleted the new token ${successor.id}`
    : `the new token ${successor.id} could not be deleted (${deleted.failure.reason}); delete it in ${route.name}`;
}

/**
 * Describes why a secret's issuer does not let `rotateSecret` create its successor, or returns `undefined` when it
 * does.
 */
function describeMissingRoute(
  routes: readonly IssuerRoute[],
  query: SecretQuery,
  issuer: string | undefined,
  renewalUrl: string | undefined,
): string | undefined {
  const secret = buildItemTitle(query);
  if (issuer === undefined) {
    return `"${secret}" does not record its issuer; record it with ${PROGRAM_NAME} set ${query.service} --issuer <name>`;
  }
  if (findIssuerRoute(routes, issuer) !== undefined) return undefined;

  const page = renewalUrl ?? "the issuer's token page";
  return `${issuer} does not have a creation route; create the successor at ${page} under a new label and store it with ${PROGRAM_NAME} capture ${query.service} --label <label>`;
}

/**
 * Describes a failure of a route, pointing to `--with` when a secret that authenticated its own rotation could not
 * create its successor.
 */
function describeRouteFailure(
  failure: RouteFailure,
  { creatingSecretHint }: IssuerRoute,
  { creatingSecret, secret }: RotateDraft,
): string {
  return failure.needsCreatingSecret === true && creatingSecretHint !== undefined && creatingSecret === secret
    ? `${failure.reason}; name ${creatingSecretHint} with --with <service>[:<account>]`
    : failure.reason;
}

/** Returns the exit code for a failure of a route: 3 when the issuer cannot serve the request, else 1. */
function exitCodeFor(failure: RouteFailure): number {
  return failure.kind === 'backend' ? EXIT_BACKEND : EXIT_NO_RESULT;
}

/** Records the step at which the rotation stopped and returns the report with the exit code. */
function failAt(report: RotateDraft, step: string, reason: string, exitCode: number): RotateOutcome {
  report.failure = { reason, step };

  return { exitCode, kind: 'reported', notes: [], report };
}

/** Records the step of a route at which the rotation stopped, with its exit code. */
function failRoute(report: RotateDraft, route: IssuerRoute, failure: RouteFailure): RotateOutcome {
  return failAt(report, failure.step, describeRouteFailure(failure, route, report), exitCodeFor(failure));
}

/**
 * Returns the addresses of the consumers that are behind a value that their field holds. A consumer of an empty field
 * is not counted, since no push can make it current.
 */
function findBehindConsumers(stored: StoredSecret): string[] {
  const values = readFieldValues(stored);

  return stored.consumers
    .filter(({ address, behind }) => behind && selectConsumerValue(address, values) !== undefined)
    .map(({ address }) => address);
}

/**
 * Returns the report of a rotation that ran to its end, exiting 1 when a consumer, a redeploy, or a production
 * check failed, and noting a secret without consumers.
 */
function finish(report: RotateDraft, notes: readonly string[] = [], exitCode?: number): RotateOutcome {
  const consumerNote =
    report.consumers.length === 0
      ? [`"${report.secret}" has no consumers; add one with ${PROGRAM_NAME} consumer add`]
      : [];
  const failed =
    report.consumers.some(({ status }) => status === 'failed') ||
    report.deployments.some(({ status }) => status !== 'serving');

  return {
    exitCode: exitCode ?? (failed ? EXIT_NO_RESULT : EXIT_OK),
    kind: 'reported',
    notes: [...consumerNote, ...notes],
    report,
  };
}

/**
 * Pushes the stored value to every consumer and redeploys each Vercel project that was pushed, returning the
 * report: the steps that a rotation and a resume share once the value is proved.
 */
async function pushAndRedeploy(
  report: RotateDraft,
  query: SecretQuery,
  store: OnePasswordStore,
  effects: RunEffects,
): Promise<RotateOutcome> {
  const pushed = pushStoredSecret(query, store, effects);
  if (typeof pushed === 'string') return failAt(report, 'push', pushed, EXIT_BACKEND);
  if (pushed === undefined)
    return failAt(report, 'push', `The secret "${report.secret}" is no longer stored.`, EXIT_NO_RESULT);
  report.consumers = pushed.outcomes;

  const pushedAddresses = pushed.outcomes.filter(({ status }) => status === 'pushed').map(({ address }) => address);
  report.deployments = await takeEffect(pushedAddresses, { runCli: effects.runConsumerCli, sleep: effects.sleep });

  const notes = pushed.recordFailure === undefined ? [] : [`the pushes were not recorded: ${pushed.recordFailure}`];
  return finish(report, notes, pushed.recordFailure === undefined ? undefined : EXIT_BACKEND);
}

/**
 * Pushes the stored secret to its consumers, returning the push, `undefined` when the secret is no longer stored, or,
 * when 1Password fails, the reason with the push that recovers.
 */
function pushStoredSecret(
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

/** Returns the values of the fields that a consumer can receive. */
function readFieldValues(stored: StoredSecret): { credential: string; username: string | undefined } {
  return { credential: stored.value, username: stored.metadata.username };
}

/**
 * Resumes a rotation with the stored value: proves it, then pushes it to every consumer and redeploys. A failed
 * proof stops the run, which has changed nothing. A dry run checks the consumers alone.
 */
async function resumeRotation({
  context,
  effects,
  query,
  report,
  route,
  store,
  stored,
}: {
  readonly context: RouteContext;
  readonly effects: RunEffects;
  readonly query: SecretQuery;
  readonly report: RotateDraft;
  readonly route: IssuerRoute;
  readonly store: OnePasswordStore;
  readonly stored: StoredSecret;
}): Promise<RotateOutcome> {
  report.pendingRevocation = parsePendingRevocation(stored.metadata.pendingRevocation).at(-1) ?? null;
  if (report.dryRun) {
    report.consumers = checkConsumers(stored, effects);
    return finish(report);
  }

  if (route.prove !== undefined) {
    const { username } = stored.metadata;
    const proved = await route.prove({ value: stored.value, ...(username !== undefined && { username }) }, context);
    if (!proved.ok) {
      report.proof = 'failed';
      return failRoute(report, route, proved.failure);
    }
    report.proof = 'proved';
  }

  return pushAndRedeploy(report, query, store, effects);
}

/** A report under construction, whose fields each step fills in. */
interface RotateDraft {
  behind: readonly string[];
  consumers: readonly ConsumerPushOutcome[];
  creatingSecret: string;
  deployments: readonly DeploymentOutcome[];
  dryRun: boolean;
  failure: { readonly reason: string; readonly step: string } | null;
  issuer: string;
  newToken: { readonly expiresOn: string | null; readonly id: string } | null;
  pendingRevocation: string | null;
  proof: 'failed' | 'proved' | null;
  resumed: boolean;
  secret: string;
  stored: boolean;
}

/** How a rotation ended: with a report, or stopped before it had anything to report. */
type RotateOutcome =
  | {
      readonly exitCode: number;
      readonly kind: 'reported';
      readonly notes: readonly string[];
      readonly report: RotateReport;
    }
  | { readonly exitCode: number; readonly kind: 'stopped'; readonly message: string };

/** Returns the outcome of a rotation that stopped before any report. */
function stop(exitCode: number, message: string): RotateOutcome {
  return { exitCode, kind: 'stopped', message };
}

/**
 * Stores the successor with its expiry, its username, and the replaced value's entry, returning `undefined`, or,
 * when 1Password fails, the reason, after deleting the successor so that the old value stays in force.
 */
async function storeSuccessor({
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

    return `${describeError(error)}; ${await deleteSuccessor(route, successor, context)}`;
  }
}

/**
 * Undoes a successor whose proof failed: restores the item's previous value, then deletes the successor. A successor
 * whose restore fails is not deleted, since the item still holds it.
 */
async function undoUnprovedSuccessor({
  context,
  failure,
  query,
  report,
  route,
  store,
  stored,
  successor,
}: {
  readonly context: RouteContext;
  readonly failure: RouteFailure;
  readonly query: SecretQuery;
  readonly report: RotateDraft;
  readonly route: IssuerRoute;
  readonly store: OnePasswordStore;
  readonly stored: StoredSecret;
  readonly successor: Successor;
}): Promise<RotateOutcome> {
  report.proof = 'failed';
  const reason = describeRouteFailure(failure, route, report);

  let restoreFailure: string | undefined;
  try {
    if (store.restoreSecret(query, stored) === 'missing') restoreFailure = 'the item is no longer stored';
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;
    restoreFailure = describeError(error);
  }
  if (restoreFailure !== undefined) {
    const held = `the previous value could not be restored (${restoreFailure}), so "${report.secret}" holds the new token ${successor.id}, which was not deleted; no consumer has it and the old value is still valid, so restore the old value from the item's history in 1Password`;
    return failAt(report, failure.step, `${reason}; ${held}`, EXIT_BACKEND);
  }
  report.stored = false;

  const deleted = await deleteSuccessor(route, successor, context);
  return failAt(report, failure.step, `${reason}; restored the previous value and ${deleted}`, exitCodeFor(failure));
}

// endregion | Helpers
