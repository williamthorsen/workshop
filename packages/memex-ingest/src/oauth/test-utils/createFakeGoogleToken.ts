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
  /** Makes every later exchange answer with an OAuth error. */
  refuse(error: string, status?: number): void;
}

/**
 * Creates a fake token endpoint that exchanges `FAKE_CODE` from `FAKE_CLIENT`, with a verifier and a redirect URI, for
 * the given access token and `FAKE_REFRESH_TOKEN`, and answers `invalid_grant` for anything else.
 */
export function createFakeGoogleToken({ accessToken }: { readonly accessToken: string }): FakeGoogleToken {
  const requests: URLSearchParams[] = [];
  let refusal: { readonly error: string; readonly status: number } | undefined;

  return {
    requests,
    fetch: (url, init) => {
      if (url !== GOOGLE_TOKEN_URL) throw new Error(`the fake token endpoint does not serve ${url}`);
      const form = new URLSearchParams(init.body);
      requests.push(form);
      if (refusal !== undefined) return Promise.resolve(respond(refusal.status, { error: refusal.error }));
      const accepted =
        form.get('grant_type') === 'authorization_code' &&
        form.get('code') === FAKE_CODE &&
        form.get('client_id') === FAKE_CLIENT.clientId &&
        form.get('client_secret') === FAKE_CLIENT.clientSecret &&
        Boolean(form.get('code_verifier')) &&
        Boolean(form.get('redirect_uri'));
      if (!accepted) return Promise.resolve(respond(400, { error: 'invalid_grant', error_description: 'Bad Request' }));
      return Promise.resolve(
        respond(200, {
          access_token: accessToken,
          refresh_token: FAKE_REFRESH_TOKEN,
          expires_in: 3599,
          token_type: 'Bearer',
        }),
      );
    },
    refuse(error, status = 400) {
      refusal = { error, status };
    },
  };
}

// region | Helpers

/** Returns a JSON response with a status. */
function respond(status: number, body: unknown): Response {
  return Response.json(body, { status });
}

// endregion | Helpers
