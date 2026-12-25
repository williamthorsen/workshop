import { describeError } from '@williamthorsen/toolbelt.errors';
import { type SecretQuery, SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';

import { findIssuerRoute } from '../issuers/findIssuerRoute.ts';
import type {
  IssueContext,
  IssuedValue,
  IssuerRoute,
  RouteContext,
  RouteFailure,
  Successor,
} from '../issuers/issuerRoute.ts';
import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import type { OnePasswordStore } from '../onepassword/createOnePasswordStore.ts';
import type { SecretMetadata } from '../onepassword/secretMetadata.ts';
import { formatSecretArguments } from './renderRotateResult.ts';
import { EXIT_BACKEND, EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME } from './reportFailures.ts';
import { deleteSuccessor, exitCodeFor } from './route-steps.ts';
import type { RunEffects } from './run.ts';

/** What `issueSecret` takes. */
export interface IssueInput {
  readonly dryRun: boolean;
  readonly effects: RunEffects;
  /** The issuer that the new item's `issuer` metadata names. */
  readonly issuer: string;
  readonly query: SecretQuery;
  /** The issuers whose API creates a value without a person. */
  readonly routes: readonly IssuerRoute[];
  /** The settings to record in the new item's Settings section. */
  readonly settings: Readonly<Record<string, string>>;
  readonly store: OnePasswordStore;
}

/** How a first issue ended: with a report, or stopped before it had anything to report. */
export type IssueOutcome =
  | { readonly exitCode: number; readonly kind: 'reported'; readonly report: IssueReport }
  | { readonly exitCode: number; readonly kind: 'stopped'; readonly message: string };

/** What a first issue did, as the renderers read it. The new value is not part of it. */
export interface IssueReport {
  readonly dryRun: boolean;
  readonly failure: { readonly reason: string; readonly step: string } | null;
  readonly issuer: string;
  readonly newValue: { readonly expiresOn: string | null; readonly id: string } | null;
  /** The issuer's IDs of the values that the new item records, or would record, as pending revocation. */
  readonly pendingRevocation: readonly string[];
  /** Whether the route proved the new value, or `null` when it did not reach a proof or does not have one. */
  readonly proof: 'failed' | 'proved' | null;
  readonly secret: string;
  readonly stored: boolean;
}

/**
 * Creates the first value of a secret that is not stored, through its issuer's route, and returns its report: create,
 * store, then prove. A failed store deletes the value, and a failed proof deletes the new item, then the value. A dry
 * run makes the route's reads and checks alone.
 */
export async function issueSecret({
  dryRun,
  effects,
  issuer,
  query,
  routes,
  settings,
  store,
}: IssueInput): Promise<IssueOutcome> {
  const secret = buildItemTitle(query);
  if (store.readSecret(query) !== 'missing') {
    return stop(
      `The secret "${secret}" is already stored; replace its value with ${PROGRAM_NAME} rotate ${formatSecretArguments(secret)}`,
    );
  }

  const route = findIssuerRoute(routes, issuer);
  const steps = route?.firstIssue;
  if (route === undefined || steps === undefined) {
    return stop(
      `${issuer} does not have a route that issues a first value; create the value on the issuer's page and store it with ${PROGRAM_NAME} set or ${PROGRAM_NAME} capture`,
    );
  }

  const report: IssueDraft = {
    dryRun,
    failure: null,
    issuer,
    newValue: null,
    pendingRevocation: [],
    proof: null,
    secret,
    stored: false,
  };
  const context: IssueContext = { effects: { now: effects.now, sleep: effects.sleep }, secret, settings };

  if (dryRun) {
    const plan = await steps.plan(context);
    if (!plan.ok) return failRoute(report, plan.failure);
    report.pendingRevocation = plan.data.pendingEntries;
    return finish(report);
  }

  const issued = await steps.issue(context);
  if (!issued.ok) return failRoute(report, issued.failure);
  const value = issued.data;
  report.newValue = { expiresOn: value.expiresOn ?? null, id: value.id };
  report.pendingRevocation = value.pendingEntries;

  // The item, once stored, contains this metadata and value, which the route's later steps read.
  const metadata = buildMetadata(issuer, settings, value);
  const routeContext: RouteContext = {
    creatingValue: '',
    effects: context.effects,
    secret,
    stored: { metadata, value: value.value },
  };
  const successor = toSuccessor(value);

  try {
    store.setSecret(query, value.value, metadata);
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;

    const deleted = await deleteSuccessor(route, successor, routeContext, 'value');
    return failAt(report, 'store', `${describeError(error)}; ${deleted}`, EXIT_BACKEND);
  }
  report.stored = true;

  if (route.prove !== undefined) {
    const credential = { value: value.value, ...(value.username !== undefined && { username: value.username }) };
    const proved = await route.prove(credential, routeContext);
    if (!proved.ok)
      return undoUnproved({ failure: proved.failure, query, report, route, routeContext, store, successor });
    report.proof = 'proved';
  }

  return finish(report);
}

// region | Helpers

/** A report under construction, whose fields each step fills in. */
type IssueDraft = { -readonly [Key in keyof IssueReport]: IssueReport[Key] };

/** Builds the new item's metadata: its issuer, settings, and the value's username, expiry, and replaced values. */
function buildMetadata(
  issuer: string,
  settings: Readonly<Record<string, string>>,
  { expiresOn, pendingEntries, username }: IssuedValue,
): SecretMetadata {
  const pendingRevocation = pendingEntries.length === 0 ? undefined : pendingEntries.join(',');

  return {
    ...(expiresOn !== undefined && { expiresOn }),
    issuer,
    ...(pendingRevocation !== undefined && { pendingRevocation }),
    settings,
    ...(username !== undefined && { username }),
  };
}

/** Records the step at which the issue stopped and returns the report with the exit code. */
function failAt(report: IssueDraft, step: string, reason: string, exitCode: number): IssueOutcome {
  report.failure = { reason, step };

  return { exitCode, kind: 'reported', report };
}

/** Records the step of a route at which the issue stopped, with its exit code. */
function failRoute(report: IssueDraft, failure: RouteFailure): IssueOutcome {
  return failAt(report, failure.step, failure.reason, exitCodeFor(failure));
}

/** Returns the report of an issue that ran to its end. */
function finish(report: IssueDraft): IssueOutcome {
  return { exitCode: EXIT_OK, kind: 'reported', report };
}

/** Returns the outcome of an issue that stopped before any report. */
function stop(message: string): IssueOutcome {
  return { exitCode: EXIT_NO_RESULT, kind: 'stopped', message };
}

/** Returns an issued value in the shape that `deleteSuccessor` takes; a first value does not replace a stored one. */
function toSuccessor({ expiresOn, id, username, value }: IssuedValue): Successor {
  return {
    ...(expiresOn !== undefined && { expiresOn }),
    id,
    pendingEntry: '',
    ...(username !== undefined && { username }),
    value,
  };
}

/**
 * Undoes a first value whose proof failed: deletes the new item, then the value. A value whose item could not be
 * deleted is kept, since the item still holds it.
 */
async function undoUnproved({
  failure,
  query,
  report,
  route,
  routeContext,
  store,
  successor,
}: {
  readonly failure: RouteFailure;
  readonly query: SecretQuery;
  readonly report: IssueDraft;
  readonly route: IssuerRoute;
  readonly routeContext: RouteContext;
  readonly store: OnePasswordStore;
  readonly successor: Successor;
}): Promise<IssueOutcome> {
  report.proof = 'failed';

  try {
    store.deleteSecret(query);
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;

    const held = `the item could not be deleted (${describeError(error)}), so "${report.secret}" holds the new value ${successor.id}, which was not deleted; delete the item in 1Password, then the value in ${route.name}`;
    return failAt(report, failure.step, `${failure.reason}; ${held}`, EXIT_BACKEND);
  }
  report.stored = false;

  const deleted = await deleteSuccessor(route, successor, routeContext, 'value');
  return failAt(report, failure.step, `${failure.reason}; deleted the new item and ${deleted}`, exitCodeFor(failure));
}

// endregion | Helpers
