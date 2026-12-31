import { GOOGLE_TOKEN_URL, type TokenFetch } from '../googleOAuth.ts';

/** The client that the fake token endpoint accepts. */
export const FAKE_CLIENT = { clientId: 'fake-client-id', clientSecret: 'fake-client-secret' } as const;

/** The authorization code that the fake token endpoint accepts. */
export const FAKE_CODE = 'fake-code';

/** The refresh token that the fake token endpoint issues. */
export const FAKE_REFRESH_TOKEN = 'fake-refresh-token';

/** An in-memory stand-in for Google's token endpoint. */
export interface FakeGoogleToken {
  readonly fetch: TokenFetch;
  /** The forms of the requests made so far, in order. */
  readonly requests: URLSearchParams[];
  /** Makes every later request answer with an OAuth error. */
  refuse(error: string, status?: number): void;
  /** Makes later requests succeed again after `refuse`. */
  accept(): void;
}

/**
 * Creates a fake token endpoint that exchanges `FAKE_CODE` from `FAKE_CLIENT`, with a verifier and a redirect URI, for
 * the given access token and `FAKE_REFRESH_TOKEN`, refreshes `FAKE_REFRESH_TOKEN` from `FAKE_CLIENT` for the access
 * token alone, and answers `invalid_grant` for anything else. Each access token is valid for `expiresInSeconds`.
 */
export function createFakeGoogleToken({
  accessToken,
  expiresInSeconds = 3599,
}: {
  readonly accessToken: string;
  readonly expiresInSeconds?: number;
}): FakeGoogleToken {
  const requests: URLSearchParams[] = [];
  let refusal: { readonly error: string; readonly status: number } | undefined;

  return {
    requests,
    fetch: (url, init) => {
      if (url !== GOOGLE_TOKEN_URL) throw new Error(`the fake token endpoint does not serve ${url}`);
      const form = new URLSearchParams(init.body);
      requests.push(form);
      if (refusal !== undefined) return Promise.resolve(respond(refusal.status, { error: refusal.error }));
      const fromClient =
        form.get('client_id') === FAKE_CLIENT.clientId && form.get('client_secret') === FAKE_CLIENT.clientSecret;
      const exchange =
        form.get('grant_type') === 'authorization_code' &&
        form.get('code') === FAKE_CODE &&
        Boolean(form.get('code_verifier')) &&
        Boolean(form.get('redirect_uri'));
      const refresh = form.get('grant_type') === 'refresh_token' && form.get('refresh_token') === FAKE_REFRESH_TOKEN;
      if (!fromClient || !(exchange || refresh)) {
        return Promise.resolve(respond(400, { error: 'invalid_grant', error_description: 'Bad Request' }));
      }
      return Promise.resolve(
        respond(200, {
          access_token: accessToken,
          ...(exchange && { refresh_token: FAKE_REFRESH_TOKEN }),
          expires_in: expiresInSeconds,
          token_type: 'Bearer',
        }),
      );
    },
    refuse(error, status = 400) {
      refusal = { error, status };
    },
    accept() {
      refusal = undefined;
    },
  };
}

// region | Helpers

/** Returns a JSON response with a status. */
function respond(status: number, body: unknown): Response {
  return Response.json(body, { status });
}

// endregion | Helpers
