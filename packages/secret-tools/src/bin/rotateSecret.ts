import { describeError } from '@williamthorsen/toolbelt.errors';
import { type SecretQuery, SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';

import { selectConsumerValue } from '../consumers/parseConsumerAddress.ts';
import { type ConsumerPushOutcome, pushToConsumer } from '../consumers/pushToConsumer.ts';
import { type DeploymentOutcome, takeEffect } from '../consumers/takeEffect.ts';
import { findIssuerRoute } from '../issuers/findIssuerRoute.ts';
import type { IssuerRoute } from '../issuers/issuerRoute.ts';
import {
  createSuccessorToken,
  planSuccessorToken,
  type SuccessorFailure,
  type SuccessorInput,
  type SuccessorResult,
  type VercelTokenApi,
} from '../issuers/vercelTokens.ts';
import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import type { OnePasswordStore, PushResult, StoredSecret } from '../onepassword/createOnePasswordStore.ts';
import { addPendingRevocation } from '../onepassword/pendingRevocation.ts';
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
  readonly api: VercelTokenApi;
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
 * Runs a rotation's steps in order and returns its report. A step that fails stops the steps after it, except that
 * a failed consumer does not stop the others or the redeploys of the projects that were pushed.
 */
export async function rotateSecret({
  api,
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
  if (missingRoute !== undefined || issuer === undefined) return stop(EXIT_NO_RESULT, missingRoute ?? '');

  const resolved = resolveCreatingSecret({ query, selection, store, stored, withQuery });
  const creatingSecret = resolved.secret;
  if (resolved.kind === 'missing') {
    return stop(EXIT_NO_RESULT, `The creating secret "${creatingSecret}" is not stored.`);
  }
  const creating = resolved.stored;

  const report: RotateDraft = {
    consumers: [],
    creatingSecret,
    deployments: [],
    dryRun,
    failure: null,
    issuer,
    newToken: null,
    pendingRevocation: null,
    secret,
    stored: false,
  };
  const input = { api, creatingToken: creating.value, now: effects.now, oldValue: stored.value };

  if (dryRun) return checkRotation(report, input, stored, effects);

  const created = await createSuccessorToken(input);
  if (!created.ok) return failAt(report, created.step, describeSuccessorFailure(created, report), exitCodeFor(created));
  const expiresOn = created.token.expiresAt === undefined ? null : formatDate(created.token.expiresAt);
  report.newToken = { expiresOn, id: created.token.id };

  const storeFailure = await storeSuccessor({
    api,
    created,
    creatingToken: creating.value,
    expiresOn,
    query,
    stored,
    store,
    withSecret: withQuery === undefined ? undefined : creatingSecret,
  });
  if (storeFailure !== undefined) return failAt(report, 'store', storeFailure, EXIT_BACKEND);
  report.stored = true;
  report.pendingRevocation = created.oldTokenId;

  const pushed = pushStoredSecret(query, store, effects);
  if (typeof pushed === 'string') return failAt(report, 'push', pushed, EXIT_BACKEND);
  if (pushed === undefined)
    return failAt(report, 'push', `The secret "${secret}" is no longer stored.`, EXIT_NO_RESULT);
  report.consumers = pushed.outcomes;

  const pushedAddresses = pushed.outcomes.filter(({ status }) => status === 'pushed').map(({ address }) => address);
  report.deployments = await takeEffect(pushedAddresses, { runCli: effects.runConsumerCli, sleep: effects.sleep });

  const notes = pushed.recordFailure === undefined ? [] : [`the pushes were not recorded: ${pushed.recordFailure}`];
  return finish(report, notes, pushed.recordFailure === undefined ? undefined : EXIT_BACKEND);
}

// region | Helpers

/**
 * Runs a dry run's reads and checks, the successor route's and each consumer's, and returns its report. Nothing is
 * created, stored, pushed, or redeployed.
 */
async function checkRotation(
  report: RotateDraft,
  input: SuccessorInput,
  stored: StoredSecret,
  effects: RunEffects,
): Promise<RotateOutcome> {
  const plan = await planSuccessorToken(input);
  if (!plan.ok) return failAt(report, plan.step, describeSuccessorFailure(plan, report), exitCodeFor(plan));

  report.pendingRevocation = plan.oldToken.id;
  const values = { credential: stored.value, username: stored.metadata.username };
  report.consumers = stored.addresses.map((address) =>
    pushToConsumer(address, selectConsumerValue(address, values), {
      dryRun: true,
      now: effects.now,
      runCli: effects.runConsumerCli,
    }),
  );
  return finish(report);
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
 * Describes a failure of the successor route, pointing to `--with` when a secret that authenticates its own rotation
 * lacks the Full Account scope.
 */
function describeSuccessorFailure(failure: SuccessorFailure, { creatingSecret, secret }: RotateDraft): string {
  return failure.step === 'check-creating-token' && creatingSecret === secret
    ? `${failure.reason}; name a stored Full Account token with --with <service>[:<account>]`
    : failure.reason;
}

/** Returns the exit code for a failure of the successor route: 3 when Vercel cannot serve the request, else 1. */
function exitCodeFor(failure: SuccessorFailure): number {
  return failure.kind === 'unauthorized' || failure.kind === 'unavailable' || failure.kind === 'unreachable'
    ? EXIT_BACKEND
    : EXIT_NO_RESULT;
}

/** Records the step at which the rotation stopped and returns the report with the exit code. */
function failAt(report: RotateDraft, step: string, reason: string, exitCode: number): RotateOutcome {
  report.failure = { reason, step };

  return { exitCode, kind: 'reported', notes: [], report };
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

/** Formats a time in milliseconds since the epoch as its UTC date, `YYYY-MM-DD`. */
function formatDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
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
    return `${describeError(error)}; the new token is stored and no consumer has it yet, so run ${PROGRAM_NAME} push ${query.service}${account}, then redeploy each Vercel project that consumes it before revoking the old token`;
  }
}

/** A report under construction, whose fields each step fills in. */
interface RotateDraft {
  consumers: readonly ConsumerPushOutcome[];
  creatingSecret: string;
  deployments: readonly DeploymentOutcome[];
  dryRun: boolean;
  failure: { readonly reason: string; readonly step: string } | null;
  issuer: string;
  newToken: { readonly expiresOn: string | null; readonly id: string } | null;
  pendingRevocation: string | null;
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
 * Stores the successor with its expiry and the old token's ID, returning `undefined`, or, when 1Password fails, the
 * reason, after deleting the successor so that the old value stays in force.
 */
async function storeSuccessor({
  api,
  created,
  creatingToken,
  expiresOn,
  query,
  store,
  stored,
  withSecret,
}: {
  readonly api: VercelTokenApi;
  readonly created: Extract<SuccessorResult, { ok: true }>;
  readonly creatingToken: string;
  readonly expiresOn: string | null;
  readonly query: SecretQuery;
  readonly store: OnePasswordStore;
  readonly stored: StoredSecret;
  readonly withSecret: string | undefined;
}): Promise<string | undefined> {
  try {
    store.setSecret(query, created.value, {
      ...(expiresOn !== null && { expiresOn }),
      pendingRevocation: addPendingRevocation(stored.metadata.pendingRevocation, created.oldTokenId),
      ...(withSecret !== undefined && { rotatedWith: withSecret }),
    });
    return undefined;
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;

    const deleted = await api.deleteToken(creatingToken, created.token.id);
    const cleanup = deleted.ok
      ? `deleted the new token ${created.token.id}`
      : `the new token ${created.token.id} could not be deleted (${deleted.failure.detail}); delete it in Vercel`;
    return `${describeError(error)}; ${cleanup}`;
  }
}

// endregion | Helpers
