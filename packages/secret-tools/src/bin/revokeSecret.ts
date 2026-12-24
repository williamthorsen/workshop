import { describeError } from '@williamthorsen/toolbelt.errors';
import { type SecretQuery, SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';

import { findIssuerRoute } from '../issuers/findIssuerRoute.ts';
import { type ApiFailure, matchesTokenValue, type VercelToken, type VercelTokenApi } from '../issuers/vercelTokens.ts';
import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import type { OnePasswordStore, StoredSecret } from '../onepassword/createOnePasswordStore.ts';
import { parsePendingRevocation } from '../onepassword/pendingRevocation.ts';
import type { RevokeEntry, RevokeReport } from './renderRevokeResult.ts';
import { EXIT_BACKEND, EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME } from './reportFailures.ts';
import type { StoreSelection } from './resolveStoreSelection.ts';
import { resolveCreatingSecret } from './rotateSecret.ts';

/** What `revokeSecret` takes. */
export interface RevokeInput {
  readonly api: VercelTokenApi;
  /** The token ID to revoke, or `undefined` to list the pending tokens and change nothing. */
  readonly confirm: string | undefined;
  readonly query: SecretQuery;
  readonly selection: StoreSelection;
  readonly store: OnePasswordStore;
  readonly withQuery: SecretQuery | undefined;
}

/**
 * Lists the tokens that a secret records as pending revocation, with what Vercel reports of each, and, with a
 * confirmed ID, deletes that token and removes it from the item. Every refusal comes before any request to Vercel
 * that changes something, and a refusal that the item alone decides comes before any request at all.
 */
export async function revokeSecret({
  api,
  confirm,
  query,
  selection,
  store,
  withQuery,
}: RevokeInput): Promise<RevokeOutcome> {
  const secret = buildItemTitle(query);
  const stored = store.readSecret(query);
  if (stored === 'missing') return stop(`The secret "${secret}" is not stored.`);

  const checked = checkStoredSecret(stored, query, confirm);
  if (typeof checked === 'string') return stop(checked);
  const { behindConsumers, issuer } = checked;

  const creating = resolveCreatingSecret({ query, selection, store, stored, withQuery });
  if (creating.kind === 'missing') return stop(`The creating secret "${creating.secret}" is not stored.`);

  const report: RevokeDraft = {
    behindConsumers,
    confirmed: confirm ?? null,
    creatingSecret: creating.secret,
    entries: [],
    failure: null,
    issuer,
    removed: false,
    secret,
  };

  const listed = await api.listTokens(creating.stored.value);
  if (!listed.ok) return failAt(report, 'list-tokens', describeApiFailure(listed.failure, report), listed.failure);
  const pending = parsePendingRevocation(stored.metadata.pendingRevocation);
  report.entries = pending.map((id) =>
    describeEntry(
      id,
      listed.data.find((token) => token.id === id),
    ),
  );
  if (confirm === undefined) return { exitCode: EXIT_OK, kind: 'reported', report };

  const target = listed.data.find((token) => token.id === confirm);
  if (target !== undefined) {
    if (matchesTokenValue(target, stored.value)) {
      return failAt(report, 'check-token', `token ${confirm} matches the current value of "${secret}"`);
    }
    const deleted = await api.deleteToken(creating.stored.value, confirm);
    if (!deleted.ok) return failAt(report, 'delete', describeApiFailure(deleted.failure, report), deleted.failure);
    report.entries = report.entries.map((entry) => (entry.id === confirm ? { ...entry, status: 'revoked' } : entry));
  }

  try {
    const removed = store.removePendingRevocation(query, confirm);
    report.removed = removed === 'removed';
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;

    const done = target === undefined ? 'Vercel no longer lists it' : 'it is revoked';
    report.failure = {
      reason: `${describeError(error)}; ${done}, and its ID is still recorded on "${secret}"`,
      step: 'record',
    };
    return { exitCode: EXIT_BACKEND, kind: 'reported', report };
  }

  return { exitCode: EXIT_OK, kind: 'reported', report };
}

/** How a revocation ended: with a report, or stopped before it had anything to report. */
export type RevokeOutcome =
  | {
      readonly exitCode: number;
      readonly kind: 'reported';
      readonly report: RevokeReport;
    }
  | { readonly exitCode: number; readonly kind: 'stopped'; readonly message: string };

// region | Helpers

/**
 * Makes the checks that the item alone decides, returning the refusal, or the issuer and the consumers that are
 * behind: something must be pending, a confirmed ID must be pending, the issuer must have a route, and a confirmation
 * requires every consumer to be current.
 */
function checkStoredSecret(
  stored: StoredSecret,
  query: SecretQuery,
  confirm: string | undefined,
): string | { readonly behindConsumers: readonly string[]; readonly issuer: string } {
  const secret = buildItemTitle(query);
  const pending = parsePendingRevocation(stored.metadata.pendingRevocation);
  if (pending.length === 0) return `"${secret}" does not record any token pending revocation.`;
  if (confirm !== undefined && !pending.includes(confirm)) {
    return `"${confirm}" is not pending revocation on "${secret}"; the pending tokens are ${pending.join(', ')}.`;
  }

  const { issuer, renewalUrl } = stored.metadata;
  if (issuer === undefined) {
    return `"${secret}" does not record its issuer; record it with ${PROGRAM_NAME} set ${query.service} --issuer <name>`;
  }
  if (findIssuerRoute(issuer) === undefined) {
    return `${issuer} does not have a revocation route; revoke the old value at ${renewalUrl ?? "the issuer's token page"}`;
  }

  const behindConsumers = stored.consumers.filter(({ behind }) => behind).map(({ address }) => address);
  if (confirm !== undefined && behindConsumers.length > 0) {
    const account = query.account === undefined ? '' : ` --account ${query.account}`;
    const verb = behindConsumers.length === 1 ? 'is' : 'are';
    return `${behindConsumers.join(', ')} ${verb} behind the current value of "${secret}", so the old token may still be in use; push it with ${PROGRAM_NAME} push ${query.service}${account} before revoking`;
  }

  return { behindConsumers, issuer };
}

/**
 * Describes a failure of Vercel's API, pointing to `--with` when Vercel refused a secret that authenticated its own
 * request.
 */
function describeApiFailure(failure: ApiFailure, { creatingSecret, secret }: RevokeDraft): string {
  return failure.kind === 'unauthorized' && creatingSecret === secret
    ? `${failure.detail}; name a stored Full Account token with --with <service>[:<account>]`
    : failure.detail;
}

/** Describes one pending entry from the token that Vercel lists under its ID, or as gone when Vercel lists none. */
function describeEntry(id: string, token: VercelToken | undefined): RevokeEntry {
  if (token === undefined) {
    return { createdOn: null, expiresOn: null, id, lastUsedOn: null, name: null, status: 'gone' };
  }

  return {
    createdOn: formatDate(token.createdAt),
    expiresOn: token.expiresAt === undefined ? null : formatDate(token.expiresAt),
    id,
    lastUsedOn: token.activeAt === undefined ? null : formatDate(token.activeAt),
    name: token.name,
    status: 'pending',
  };
}

/**
 * Records the step at which the revocation stopped, exiting 3 when Vercel could not serve the request or did not
 * accept the creating token, and 1 otherwise.
 */
function failAt(report: RevokeDraft, step: string, reason: string, failure?: ApiFailure): RevokeOutcome {
  report.failure = { reason, step };
  const backend =
    failure?.kind === 'unauthorized' || failure?.kind === 'unavailable' || failure?.kind === 'unreachable';

  return { exitCode: backend ? EXIT_BACKEND : EXIT_NO_RESULT, kind: 'reported', report };
}

/** Formats a time in milliseconds since the epoch as its UTC date, `YYYY-MM-DD`. */
function formatDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** A report under construction, whose fields each step fills in. */
interface RevokeDraft {
  behindConsumers: readonly string[];
  confirmed: string | null;
  creatingSecret: string;
  entries: readonly RevokeEntry[];
  failure: { readonly reason: string; readonly step: string } | null;
  issuer: string;
  removed: boolean;
  secret: string;
}

/** Returns the outcome of a revocation that stopped before any report, which exits 1. */
function stop(message: string): RevokeOutcome {
  return { exitCode: EXIT_NO_RESULT, kind: 'stopped', message };
}

// endregion | Helpers
