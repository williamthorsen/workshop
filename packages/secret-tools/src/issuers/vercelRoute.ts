import type { IssuerRoute, PendingEntry, RouteContext, RouteFailure, RouteResult } from './issuerRoute.ts';
import {
  type ApiFailure,
  createSuccessorToken,
  matchesTokenValue,
  planSuccessorToken,
  type SuccessorFailure,
  type SuccessorInput,
  type VercelToken,
  type VercelTokenApi,
} from './vercelTokens.ts';

/**
 * Creates the route for Vercel tokens, authenticated by the creating secret, which must have the Full Account scope
 * to create a token. A revocation reuses the token list that `describePending` read in the same run.
 */
export function createVercelRoute({ api }: { readonly api: VercelTokenApi }): IssuerRoute {
  let listed: readonly VercelToken[] | undefined;

  /** Returns the account's active tokens, reading them once per route. */
  async function listTokens(creatingValue: string): Promise<RouteResult<readonly VercelToken[]>> {
    if (listed !== undefined) return { data: listed, ok: true };

    const result = await api.listTokens(creatingValue);
    if (!result.ok) return { failure: fromApiFailure('list-tokens', result.failure), ok: false };
    listed = result.data;
    return { data: listed, ok: true };
  }

  return {
    creatingSecretHint: 'a stored Full Account token',
    name: 'Vercel',

    async create(context) {
      const created = await createSuccessorToken(buildSuccessorInput(api, context));
      if (!created.ok) return { failure: fromSuccessorFailure(created), ok: false };

      const { expiresAt, id } = created.token;
      return {
        data: {
          id,
          pendingEntry: created.oldTokenId,
          value: created.value,
          ...(expiresAt !== undefined && { expiresOn: formatDate(expiresAt) }),
        },
        ok: true,
      };
    },

    async deleteSuccessor(successor, { creatingValue }) {
      const deleted = await api.deleteToken(creatingValue, successor.id);

      return deleted.ok
        ? { data: undefined, ok: true }
        : { failure: fromApiFailure('delete', deleted.failure), ok: false };
    },

    async describePending(entries, { creatingValue }) {
      const tokens = await listTokens(creatingValue);
      if (!tokens.ok) return tokens;

      return {
        data: entries.map((id) =>
          describeEntry(
            id,
            tokens.data.find((token) => token.id === id),
          ),
        ),
        ok: true,
      };
    },

    async plan(context) {
      const plan = await planSuccessorToken(buildSuccessorInput(api, context));

      return plan.ok
        ? { data: { pendingEntry: plan.oldToken.id }, ok: true }
        : { failure: fromSuccessorFailure(plan), ok: false };
    },

    async revoke(entry, { creatingValue, secret, stored }) {
      const tokens = await listTokens(creatingValue);
      if (!tokens.ok) return tokens;

      const target = tokens.data.find((token) => token.id === entry);
      if (target === undefined) return { data: 'gone', ok: true };
      if (matchesTokenValue(target, stored.value)) {
        return {
          failure: {
            kind: 'failed',
            reason: `token ${entry} matches the current value of "${secret}"`,
            step: 'check-token',
          },
          ok: false,
        };
      }

      const deleted = await api.deleteToken(creatingValue, entry);
      return deleted.ok
        ? { data: 'revoked', ok: true }
        : { failure: fromApiFailure('delete', deleted.failure), ok: false };
    },
  };
}

// region | Helpers

/** Builds what `planSuccessorToken` and `createSuccessorToken` take from a route's context. */
function buildSuccessorInput(api: VercelTokenApi, { creatingValue, effects, stored }: RouteContext): SuccessorInput {
  return { api, creatingToken: creatingValue, now: effects.now, oldValue: stored.value };
}

/** Classifies a call's failure: whether Vercel could not serve the request or did not accept the creating token. */
function classifyKind(kind: ApiFailure['kind']): RouteFailure['kind'] {
  return kind === 'unauthorized' || kind === 'unavailable' || kind === 'unreachable' ? 'backend' : 'failed';
}

/** Describes one pending entry from the token that Vercel lists under its ID, or as gone when Vercel lists none. */
function describeEntry(id: string, token: VercelToken | undefined): PendingEntry {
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

/** Formats a time in milliseconds since the epoch as its UTC date, `YYYY-MM-DD`. */
function formatDate(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** Builds a route failure from a call's failure, which a Full Account creating secret may avoid when unauthorized. */
function fromApiFailure(step: string, failure: ApiFailure): RouteFailure {
  return {
    kind: classifyKind(failure.kind),
    reason: failure.detail,
    step,
    ...(failure.kind === 'unauthorized' && { needsCreatingSecret: true }),
  };
}

/** Builds a route failure from a successor's failure, which a Full Account creating secret avoids at its check. */
function fromSuccessorFailure({ kind, reason, step }: SuccessorFailure): RouteFailure {
  return {
    kind: kind === 'refusal' ? 'failed' : classifyKind(kind),
    reason,
    step,
    ...(step === 'check-creating-token' && { needsCreatingSecret: true }),
  };
}

// endregion | Helpers
