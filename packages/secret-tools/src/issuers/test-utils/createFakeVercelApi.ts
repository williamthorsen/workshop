import { isRecord } from '@williamthorsen/toolbelt.objects';

/**
 * Creates an in-memory stand-in for Vercel's token API, served through a `fetch` function, that holds tokens by
 * value and behaves as the real API did when probed: Only a token with the user scope creates tokens, and the list
 * pages through `until`. Every request is recorded with its method, path, and the token that authenticated it.
 */
export function createFakeVercelApi({
  failures = {},
  now = FAKE_VERCEL_NOW,
  pageSize = 2,
  tokens = [],
}: FakeVercelApiOptions = {}): FakeVercelApi {
  const held = tokens.map((token) => ({ ...token }));
  const requests: FakeVercelRequest[] = [];
  let created = 0;

  /** Answers one request against the held tokens. */
  function answer(method: string, url: URL, bearer: string, body: unknown): Response {
    const route = `${method} ${url.pathname}`;
    const failure = failures[route];
    if (failure !== undefined) return json(failure.status, { error: { message: failure.message } });

    const caller = held.find((token) => token.value === bearer && !token.deleted);
    if (caller === undefined) return json(401, { error: { message: 'Not authorized' } });

    if (route === 'GET /v5/user/tokens/current') return json(200, { token: describe(caller) });
    if (route === 'GET /v6/user/tokens') {
      const active = held.filter((token) => !token.deleted);
      const start = Number(url.searchParams.get('until') ?? '0');
      const page = active.slice(start, start + pageSize);
      const next = start + pageSize < active.length ? String(start + pageSize) : null;
      return json(200, { pagination: { count: page.length, next, prev: null }, tokens: page.map(describe) });
    }
    if (route === 'POST /v3/user/tokens') {
      if (caller.scopes.every((scope) => scope.type !== 'user')) {
        return json(403, { error: { message: 'To create a token you must be authenticated to scope "me"' } });
      }
      const request = isRecord(body) ? body : {};
      const teamId = url.searchParams.get('teamId') ?? undefined;
      const projectId = typeof request['projectId'] === 'string' ? request['projectId'] : undefined;
      created += 1;
      const token: FakeVercelToken = {
        createdAt: now,
        expiresAt: typeof request['expiresAt'] === 'number' ? request['expiresAt'] : undefined,
        id: `tok_new${created}`,
        name: typeof request['name'] === 'string' ? request['name'] : '',
        projectId,
        scopes: teamId === undefined ? [{ type: 'user' }] : [{ teamId, type: 'team' }],
        teamId,
        value: `vcp_NEW${created}value-${'x'.repeat(20)}`,
        ...(projectId !== undefined && { scope: 'project-only' }),
      };
      held.push(token);
      return json(200, { bearerToken: token.value, token: describe(token) });
    }
    if (method === 'DELETE' && url.pathname.startsWith('/v3/user/tokens/')) {
      const id = decodeURIComponent(url.pathname.slice('/v3/user/tokens/'.length));
      const target = held.find((token) => token.id === id && !token.deleted);
      if (target === undefined) return json(404, { error: { message: 'Token not found' } });
      target.deleted = true;
      return json(200, { tokenId: id });
    }

    return json(404, { error: { message: `No route ${route}` } });
  }

  const fetch: typeof globalThis.fetch = (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    const bearer = (headers.get('authorization') ?? '').replace(/^Bearer /, '');
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    requests.push({ bearer, body, method, path: url.pathname, query: url.search });

    return Promise.resolve(answer(method, url, bearer, body));
  };

  return { fetch, requests, tokens: held };
}

/** Builds a held token whose prefix and suffix are the first 4 and last 6 characters of its value. */
export function createFakeVercelToken(
  overrides: Partial<FakeVercelToken> & Pick<FakeVercelToken, 'id' | 'value'>,
): FakeVercelToken {
  return {
    createdAt: NOW - DAY,
    expiresAt: NOW + 29 * DAY,
    name: overrides.id,
    scopes: [{ type: 'user' }],
    ...overrides,
  };
}

/** The time, in milliseconds since the epoch, at which the fake creates tokens: 2026-12-23T12:00:00Z. */
export const FAKE_VERCEL_NOW = Date.UTC(2026, 11, 23, 12);

/** The fake API: its `fetch`, the requests that it received, and the tokens that it holds. */
export interface FakeVercelApi {
  readonly fetch: typeof globalThis.fetch;
  readonly requests: FakeVercelRequest[];
  readonly tokens: FakeVercelToken[];
}

/** What `createFakeVercelApi` takes: the held tokens, the list's page size, and answers that replace a route's. */
export interface FakeVercelApiOptions {
  /** Keyed by `<METHOD> <path>`, such as `POST /v3/user/tokens`. */
  readonly failures?: Readonly<Record<string, { readonly message: string; readonly status: number }>>;
  /** The time, in milliseconds since the epoch, at which the fake creates tokens. */
  readonly now?: number;
  readonly pageSize?: number;
  readonly tokens?: readonly FakeVercelToken[];
}

/** One request that the fake received. */
export interface FakeVercelRequest {
  readonly bearer: string;
  readonly body: unknown;
  readonly method: string;
  readonly path: string;
  readonly query: string;
}

/** A token that the fake holds, with its value. */
export interface FakeVercelToken {
  readonly activeAt?: number;
  readonly createdAt: number;
  deleted?: boolean;
  readonly expiresAt: number | undefined;
  readonly id: string;
  readonly name: string;
  readonly projectId?: string | undefined;
  readonly scope?: string;
  readonly scopes: ReadonlyArray<{ readonly teamId?: string; readonly type: string }>;
  readonly teamId?: string | undefined;
  readonly value: string;
}

// region | Helpers

const DAY = 24 * 60 * 60 * 1000;

const NOW = FAKE_VERCEL_NOW;

/** Describes a token as the API does, with its prefix and suffix and without its value. */
function describe(token: FakeVercelToken): Record<string, unknown> {
  const { deleted: _deleted, value, ...metadata } = token;

  return { ...metadata, kind: 'access-token', prefix: value.slice(0, 4), suffix: value.slice(-6), type: 'token' };
}

/** Builds a JSON response. */
function json(status: number, body: unknown): Response {
  return Response.json(body, { headers: { 'content-type': 'application/json' }, status });
}

// endregion | Helpers
