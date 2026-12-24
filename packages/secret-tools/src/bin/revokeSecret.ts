import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { type SecretQuery, SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';

import { findIssuerRoute } from '../issuers/findIssuerRoute.ts';
import type { IssuerRoute } from '../issuers/issuerRoute.ts';
import { type ApiFailure, matchesTokenValue, type VercelToken, type VercelTokenApi } from '../issuers/vercelTokens.ts';
import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import type { OnePasswordStore, StoredSecret } from '../onepassword/createOnePasswordStore.ts';
import { parsePendingRevocation } from '../onepassword/pendingRevocation.ts';
import { revokeInBrowser, type RevokeInBrowserOptions } from '../revoke/revokeInBrowser.ts';
import type { RevokeEntry, RevokeReport } from './renderRevokeResult.ts';
import { EXIT_BACKEND, EXIT_NO_RESULT, EXIT_OK, PROGRAM_NAME } from './reportFailures.ts';
import type { StoreSelection } from './resolveStoreSelection.ts';
import { resolveCreatingSecret } from './rotateSecret.ts';

/** What `revokeSecret` takes. */
export interface RevokeInput {
  /**
   * Removes the confirmed label without opening a page, once the developer confirms that the issuer no longer lists
   * its token. Only an issuer without an API takes it.
   */
  readonly alreadyRevoked?: boolean;
  readonly api: VercelTokenApi;
  /** The page and the selectors that revoke a token in the browser, which only an issuer without an API takes. */
  readonly browser?: BrowserRevocation;
  /** The token ID to revoke, or `undefined` to list the pending tokens and change nothing. */
  readonly confirm: string | undefined;
  readonly query: SecretQuery;
  /** The issuers whose API revokes a token without a person. */
  readonly routes: readonly IssuerRoute[];
  readonly selection: StoreSelection;
  readonly store: OnePasswordStore;
  readonly withQuery: SecretQuery | undefined;
}

/**
 * Lists the tokens that a secret records as pending revocation and, with a confirmed entry, revokes that token and
 * removes it from the item. For Vercel, an entry is a token ID, the listing shows what Vercel reports of each, and the
 * token is deleted through its API; for an issuer without an API, an entry is a token's label, the listing makes no
 * request, and the token is revoked in the browser. Every refusal comes before any request that changes something, and
 * a refusal that the item alone decides comes before any request at all.
 */
export async function revokeSecret({
  alreadyRevoked = false,
  api,
  browser,
  confirm,
  query,
  routes,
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

  if (findIssuerRoute(routes, issuer) === undefined) {
    return revokeWithoutApi({ alreadyRevoked, behindConsumers, browser, confirm, issuer, query, store, stored });
  }
  if (alreadyRevoked) {
    throw new UsageError(`${issuer} reports its tokens through its API; revoke without --already-revoked.`);
  }
  if (browser !== undefined) {
    throw new UsageError(`${issuer} has a revocation API; revoke without --endpoint and the browser's selectors.`);
  }
  if (confirm !== undefined && behindConsumers.length > 0) return stop(describeBehind(behindConsumers, query));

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
    route: 'api',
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

/** The page and the selectors with which `revoke` revokes a token in the browser. */
export type BrowserRevocation = Omit<RevokeInBrowserOptions, 'label'>;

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
 * Makes the checks that the item alone decides and that every route shares, returning the refusal, or the issuer and
 * the consumers that are behind: something must be pending, a confirmed entry must be pending, and the item must
 * record its issuer.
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

  const { issuer } = stored.metadata;
  if (issuer === undefined) {
    return `"${secret}" does not record its issuer; record it with ${PROGRAM_NAME} set ${query.service} --issuer <name>`;
  }

  const behindConsumers = stored.consumers.filter(({ behind }) => behind).map(({ address }) => address);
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

/** Describes the refusal of a confirmation while consumers are behind the current value. */
function describeBehind(behindConsumers: readonly string[], query: SecretQuery): string {
  const account = query.account === undefined ? '' : ` --account ${query.account}`;
  const verb = behindConsumers.length === 1 ? 'is' : 'are';

  return `${behindConsumers.join(', ')} ${verb} behind the current value of "${buildItemTitle(query)}", so the old token may still be in use; push it with ${PROGRAM_NAME} push ${query.service}${account} before revoking`;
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

/** Describes one pending label of an issuer without an API, which the listing does not look up. */
function describeLabelEntry(label: string): RevokeEntry {
  return { createdOn: null, expiresOn: null, id: label, lastUsedOn: null, name: null, status: 'pending' };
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

/**
 * Removes a label from the entries pending revocation and completes the report, exiting 3 when the item cannot be
 * updated, with the token's state and the `forget` command that removes the label on a later run.
 */
function removeLabel({
  forget,
  label,
  query,
  report,
  store,
  tokenState,
}: {
  readonly forget: string;
  readonly label: string;
  readonly query: SecretQuery;
  readonly report: RevokeDraft;
  readonly store: OnePasswordStore;
  readonly tokenState: 'no longer listed' | 'revoked';
}): RevokeOutcome {
  try {
    report.removed = store.removePendingRevocation(query, label) === 'removed';
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;

    report.failure = {
      reason: `${describeError(error)}; it is ${tokenState}, and its label is still recorded on "${report.secret}"; remove it with ${forget}`,
      step: 'record',
    };
    return { exitCode: EXIT_BACKEND, kind: 'reported', report };
  }

  return { exitCode: EXIT_OK, kind: 'reported', report };
}

/** A report under construction, whose fields each step fills in. */
interface RevokeDraft {
  behindConsumers: readonly string[];
  confirmed: string | null;
  creatingSecret: string | null;
  entries: readonly RevokeEntry[];
  failure: { readonly reason: string; readonly step: string } | null;
  issuer: string;
  removed: boolean;
  route: 'api' | 'browser';
  secret: string;
}

/**
 * Lists the labels pending revocation for an issuer without an API, without a request, or revokes the confirmed one
 * in the browser and removes it from the item. A browser that has no page, or several, that `--page` selects is a
 * usage error; a browser that cannot be reached, and an item that cannot be updated after the revocation, exit 3.
 */
async function revokeWithoutApi({
  alreadyRevoked,
  behindConsumers,
  browser,
  confirm,
  issuer,
  query,
  store,
  stored,
}: {
  readonly alreadyRevoked: boolean;
  readonly behindConsumers: readonly string[];
  readonly browser: BrowserRevocation | undefined;
  readonly confirm: string | undefined;
  readonly issuer: string;
  readonly query: SecretQuery;
  readonly store: OnePasswordStore;
  readonly stored: StoredSecret;
}): Promise<RevokeOutcome> {
  const secret = buildItemTitle(query);
  const report: RevokeDraft = {
    behindConsumers,
    confirmed: confirm ?? null,
    creatingSecret: null,
    entries: parsePendingRevocation(stored.metadata.pendingRevocation).map(describeLabelEntry),
    failure: null,
    issuer,
    removed: false,
    route: 'browser',
    secret,
  };
  if (confirm === undefined) return { exitCode: EXIT_OK, kind: 'reported', report };

  const forget = `${PROGRAM_NAME} revoke ${query.service}${query.account === undefined ? '' : ` --account ${query.account}`} --confirm "${confirm}" --already-revoked`;
  if (alreadyRevoked) {
    report.entries = report.entries.map((entry) => (entry.id === confirm ? { ...entry, status: 'gone' } : entry));
    return removeLabel({ forget, label: confirm, query, report, store, tokenState: 'no longer listed' });
  }

  if (browser === undefined) {
    const page = stored.metadata.renewalUrl ?? "the issuer's token page";
    return stop(
      `${issuer} does not have a revocation API; revoke "${confirm}" in the browser at ${page} with --endpoint, --revoke-selector, --dialog-selector, and --confirm-selector`,
    );
  }
  if (behindConsumers.length > 0) return stop(describeBehind(behindConsumers, query));

  const { failure } = await revokeInBrowser({ ...browser, label: confirm });
  if (failure?.kind === 'ambiguous-page' || failure?.kind === 'no-page') {
    throw new UsageError(`${failure.reason} Name the page with --page <url-prefix>.`);
  }
  if (failure !== undefined) {
    const mayBeGone = failure.step === 'find-revoke' || failure.step === 'wait-close';
    const reason = mayBeGone
      ? `${failure.reason} When the developer confirms that the issuer no longer lists the token, remove its label with ${forget}`
      : failure.reason;
    report.failure = { reason, step: failure.step };
    const unreachable = failure.step === 'open-page';

    return { exitCode: unreachable ? EXIT_BACKEND : EXIT_NO_RESULT, kind: 'reported', report };
  }
  report.entries = report.entries.map((entry) => (entry.id === confirm ? { ...entry, status: 'revoked' } : entry));

  return removeLabel({ forget, label: confirm, query, report, store, tokenState: 'revoked' });
}

/** Returns the outcome of a revocation that stopped before any report, which exits 1. */
function stop(message: string): RevokeOutcome {
  return { exitCode: EXIT_NO_RESULT, kind: 'stopped', message };
}

// endregion | Helpers
