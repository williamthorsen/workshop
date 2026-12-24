import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';

/** A call's failure: Vercel not reached or failing, a token not accepted, a refusal, or another failure. */
export interface ApiFailure {
  readonly detail: string;
  readonly kind: 'failed' | 'refused' | 'unauthorized' | 'unavailable' | 'unreachable';
}

/** The result of one call to the API. */
export type ApiResult<Data> =
  { readonly ok: true; readonly data: Data } | { readonly ok: false; readonly failure: ApiFailure };

/**
 * Creates the successor of the Vercel token whose value is `oldValue`, authenticated by `creatingToken`, which must
 * have the user scope, since a team or project token cannot create tokens. The old token is found in the account's
 * token list by its prefix and suffix, and the successor takes its name, its scope, and its lifetime, counted from
 * `now`; a scope that the successor cannot reproduce is refused rather than widened.
 */
export async function createSuccessorToken(input: SuccessorInput): Promise<SuccessorResult> {
  const plan = await planSuccessorToken(input);
  if (!plan.ok) return plan;

  const created = await input.api.createToken(input.creatingToken, plan.request);
  if (!created.ok) return fail('create-token', created.failure);

  return { ok: true, oldTokenId: plan.oldToken.id, token: created.data.token, value: created.data.value };
}

/** What `createToken` sends: the old token's name, scope, and expiry, in milliseconds since the epoch. */
export interface CreateTokenRequest {
  readonly expiresAt: number | undefined;
  readonly name: string;
  readonly projectId?: string;
  readonly teamId?: string;
}

/**
 * Creates a client of Vercel's token API, which authenticates each call with the token that it is given. A token
 * reaches Vercel only in a request's `Authorization` header, and a failure never quotes a response body.
 */
export function createVercelTokenApi({ baseUrl = VERCEL_API_URL, fetch }: VercelTokenApiOptions): VercelTokenApi {
  /** Sends one request and parses its JSON body, describing a failure by its kind and Vercel's message. */
  async function request(token: string, method: string, path: string, body?: unknown): Promise<ApiResult<unknown>> {
    let response: Response;
    try {
      response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        ...(body !== undefined && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS),
      });
    } catch (error) {
      return {
        ok: false,
        failure: { kind: 'unreachable', detail: `Vercel's API could not be reached (${describeError(error)})` },
      };
    }

    const data = parseJson(await response.text());
    if (response.ok) return { ok: true, data };

    const message = isRecord(data) && isRecord(data['error']) ? data['error']['message'] : undefined;
    const quoted = typeof message === 'string' && message !== '' && !message.includes(token) ? `: ${message}` : '';
    const detail = `Vercel's API answered ${response.status}${quoted}`;
    return { ok: false, failure: { kind: classifyStatus(response.status), detail } };
  }

  return {
    async createToken(token, { expiresAt, name, projectId, teamId }) {
      const query = teamId === undefined ? '' : `?teamId=${encodeURIComponent(teamId)}`;
      const body = {
        name,
        ...(expiresAt !== undefined && { expiresAt }),
        ...(projectId !== undefined && { projectId }),
      };
      const result = await request(token, 'POST', `/v3/user/tokens${query}`, body);
      if (!result.ok) return result;

      const { data } = result;
      const created = isRecord(data) ? parseToken(data['token']) : undefined;
      const value = isRecord(data) ? data['bearerToken'] : undefined;
      if (created === undefined || typeof value !== 'string' || value === '') {
        return {
          ok: false,
          failure: { kind: 'failed', detail: "Vercel's API created a token but answered in an unexpected shape" },
        };
      }

      return { ok: true, data: { token: created, value } };
    },

    async deleteToken(token, id) {
      const result = await request(token, 'DELETE', `/v3/user/tokens/${encodeURIComponent(id)}`);

      return result.ok ? { ok: true, data: undefined } : result;
    },

    async listTokens(token) {
      const tokens: VercelToken[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const query = `?kind=access-token&status=active${cursor === undefined ? '' : `&until=${encodeURIComponent(cursor)}`}`;
        const result = await request(token, 'GET', `/v6/user/tokens${query}`);
        if (!result.ok) return result;

        const { data } = result;
        const listed = isRecord(data) ? data['tokens'] : undefined;
        if (!Array.isArray(listed)) {
          return { ok: false, failure: { kind: 'failed', detail: "Vercel's token list has an unexpected shape" } };
        }
        for (const entry of listed) {
          const parsed = parseToken(entry);
          if (parsed !== undefined) tokens.push(parsed);
        }

        const pagination = isRecord(data) ? data['pagination'] : undefined;
        const next = isRecord(pagination) ? pagination['next'] : undefined;
        if (typeof next !== 'string' && typeof next !== 'number') return { ok: true, data: tokens };
        cursor = String(next);
      }

      return { ok: false, failure: { kind: 'failed', detail: `Vercel's token list has more than ${MAX_PAGES} pages` } };
    },

    async readCurrentToken(token) {
      const result = await request(token, 'GET', '/v5/user/tokens/current');
      if (!result.ok) return result;

      const parsed = isRecord(result.data) ? parseToken(result.data['token']) : undefined;
      if (parsed === undefined) {
        return { ok: false, failure: { kind: 'failed', detail: "Vercel's token metadata has an unexpected shape" } };
      }

      return { ok: true, data: parsed };
    },
  };
}

/** Returns whether a value is the token's, by the prefix and suffix of the value that Vercel shows for the token. */
export function matchesTokenValue({ prefix, suffix }: VercelToken, value: string): boolean {
  return prefix !== '' && suffix !== '' && value.startsWith(prefix) && value.endsWith(suffix);
}

/**
 * Makes every read and check that precedes the creation of a successor, and returns the old token with the request
 * that would create its successor, or the step at which the creation would stop. It never writes, so a dry run
 * calls it alone.
 */
export async function planSuccessorToken({
  api,
  creatingToken,
  now,
  oldValue,
}: SuccessorInput): Promise<SuccessorPlan | SuccessorFailure> {
  const current = await api.readCurrentToken(creatingToken);
  if (!current.ok) return fail('read-creating-token', current.failure);
  if (current.data.scopes.every((scope) => scope.type !== 'user')) {
    return refuse(
      'check-creating-token',
      'the creating token does not have the Full Account scope, which Vercel requires to create a token',
    );
  }

  const listed = await api.listTokens(creatingToken);
  if (!listed.ok) return fail('find-old-token', listed.failure);
  const matches = listed.data.filter((token) => matchesTokenValue(token, oldValue));
  if (matches.length === 0) {
    return refuse('find-old-token', "the account's active access tokens do not include the stored token");
  }
  const [old] = matches;
  if (old === undefined || matches.length > 1) {
    return refuse(
      'find-old-token',
      `${matches.length} of the account's tokens match the stored token's prefix and suffix`,
    );
  }

  const scope = resolveScope(old);
  if (typeof scope === 'string') return refuse('copy-scope', scope);

  const expiresAt = old.expiresAt === undefined ? undefined : now().getTime() + (old.expiresAt - old.createdAt);

  return { ok: true, oldToken: old, request: { expiresAt, name: old.name, ...scope } };
}

/** The step at which a successor was not created, why, and whether Vercel refused or could not be used. */
export interface SuccessorFailure {
  readonly kind: ApiFailure['kind'] | 'refusal';
  readonly ok: false;
  readonly reason: string;
  readonly step: string;
}

/** What `createSuccessorToken` takes. */
export interface SuccessorInput {
  readonly api: VercelTokenApi;
  /** The value of a token with the user scope, which authenticates every call. */
  readonly creatingToken: string;
  readonly now: () => Date;
  /** The value of the token that the successor replaces. */
  readonly oldValue: string;
}

/** The old token and the request that creates its successor, as `planSuccessorToken` returns them. */
export interface SuccessorPlan {
  readonly ok: true;
  readonly oldToken: VercelToken;
  readonly request: CreateTokenRequest;
}

/** The successor's value and metadata with the old token's ID, or the step at which the creation stopped. */
export type SuccessorResult =
  | SuccessorFailure
  | { readonly ok: true; readonly oldTokenId: string; readonly token: VercelToken; readonly value: string };

/** The default base URL of Vercel's API. */
export const VERCEL_API_URL = 'https://api.vercel.com';

/** A token's metadata as Vercel's API reports it, with times in milliseconds since the epoch. */
export interface VercelToken {
  /** When the token was last used, or `undefined` when Vercel does not report a use. */
  readonly activeAt: number | undefined;
  readonly createdAt: number;
  readonly expiresAt: number | undefined;
  readonly id: string;
  readonly name: string;
  readonly prefix: string;
  readonly projectId: string | undefined;
  /** `project-only` for a token scoped to one project. */
  readonly scope: string | undefined;
  readonly scopes: ReadonlyArray<{ readonly teamId: string | undefined; readonly type: string }>;
  readonly suffix: string;
  readonly teamId: string | undefined;
}

/** The calls that a rotation makes to Vercel's token API, each authenticated by the token that it is given. */
export interface VercelTokenApi {
  readonly createToken: (
    token: string,
    request: CreateTokenRequest,
  ) => Promise<ApiResult<{ readonly token: VercelToken; readonly value: string }>>;
  readonly deleteToken: (token: string, id: string) => Promise<ApiResult<undefined>>;
  /** Returns the account's active access tokens, following every page of the list. */
  readonly listTokens: (token: string) => Promise<ApiResult<VercelToken[]>>;
  /** Returns the metadata of the token that authenticates the call. */
  readonly readCurrentToken: (token: string) => Promise<ApiResult<VercelToken>>;
}

/** What `createVercelTokenApi` takes. */
export interface VercelTokenApiOptions {
  readonly baseUrl?: string;
  readonly fetch: typeof globalThis.fetch;
}

// region | Helpers

/** The most pages of the token list that a rotation reads, which bounds a list whose cursor never ends. */
const MAX_PAGES = 50;

const REQUEST_TIMEOUT_MILLISECONDS = 30_000;

/** Classifies a status that is not a success. */
function classifyStatus(status: number): ApiFailure['kind'] {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'refused';
  if (status >= 500) return 'unavailable';

  return 'failed';
}

/** Builds the failure of a step from a call's failure. */
function fail(step: string, failure: ApiFailure): SuccessorFailure {
  return { kind: failure.kind, ok: false, reason: failure.detail, step };
}

/** Parses JSON, returning `undefined` for a body that is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Reads a token's metadata, returning `undefined` for an entry without the fields that a rotation needs. */
function parseToken(entry: unknown): VercelToken | undefined {
  if (!isRecord(entry) || typeof entry['id'] !== 'string' || typeof entry['createdAt'] !== 'number') return undefined;

  const scopes = Array.isArray(entry['scopes']) ? entry['scopes'].filter(isRecord) : [];
  return {
    activeAt: typeof entry['activeAt'] === 'number' ? entry['activeAt'] : undefined,
    createdAt: entry['createdAt'],
    expiresAt: typeof entry['expiresAt'] === 'number' ? entry['expiresAt'] : undefined,
    id: entry['id'],
    name: typeof entry['name'] === 'string' ? entry['name'] : '',
    prefix: typeof entry['prefix'] === 'string' ? entry['prefix'] : '',
    projectId: typeof entry['projectId'] === 'string' ? entry['projectId'] : undefined,
    scope: typeof entry['scope'] === 'string' ? entry['scope'] : undefined,
    scopes: scopes.map((scope) => ({
      teamId: typeof scope['teamId'] === 'string' ? scope['teamId'] : undefined,
      type: typeof scope['type'] === 'string' ? scope['type'] : '',
    })),
    suffix: typeof entry['suffix'] === 'string' ? entry['suffix'] : '',
    teamId: typeof entry['teamId'] === 'string' ? entry['teamId'] : undefined,
  };
}

/** Builds the refusal of a step. */
function refuse(step: string, reason: string): SuccessorFailure {
  return { kind: 'refusal', ok: false, reason, step };
}

/**
 * Returns the team and project that reproduce a token's scope, or why its scope cannot be reproduced: The token
 * must have one user scope, or one team scope with an optional project.
 */
function resolveScope(token: VercelToken): string | { projectId?: string; teamId?: string } {
  const types = token.scopes.map(({ type }) => type);
  if (token.scope !== undefined && token.scope !== 'project-only') {
    return `the old token's scope "${token.scope}" is not one that a rotation can reproduce`;
  }
  if (types.length === 1 && types[0] === 'user' && token.projectId === undefined && token.teamId === undefined)
    return {};

  const teamId = token.scopes[0]?.teamId;
  if (types.length !== 1 || types[0] !== 'team' || teamId === undefined) {
    return "the old token's scopes are not a single user or team scope, which a rotation can reproduce";
  }
  if (token.projectId !== undefined && token.scope !== 'project-only') {
    return 'the old token names a project without the project-only scope, which a rotation cannot reproduce';
  }

  return token.projectId === undefined ? { teamId } : { projectId: token.projectId, teamId };
}

// endregion | Helpers
