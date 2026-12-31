import crypto from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { ClientFileError } from '../ClientFileError.ts';
import {
  buildAuthorizationUrl,
  createPkce,
  exchangeCode,
  GMAIL_READONLY_SCOPE,
  GOOGLE_AUTHORIZATION_URL,
  parseClientFile,
  refreshAccessToken,
} from '../googleOAuth.ts';
import { GoogleOAuthError } from '../GoogleOAuthError.ts';
import {
  createFakeGoogleToken,
  FAKE_CLIENT,
  FAKE_CODE,
  FAKE_REFRESH_TOKEN,
} from '../test-utils/createFakeGoogleToken.ts';

const REDIRECT_URI = 'http://127.0.0.1:5555/';

describe(buildAuthorizationUrl, () => {
  it('asks for read-only Gmail access offline, with forced consent, an S256 challenge, the state, and a hint', () => {
    const url = new URL(
      buildAuthorizationUrl({
        clientId: 'id',
        redirectUri: REDIRECT_URI,
        challenge: 'challenge',
        state: 'state',
        loginHint: 'me@example.com',
      }),
    );

    expect(`${url.origin}${url.pathname}`).toBe(GOOGLE_AUTHORIZATION_URL);
    expect(Object.fromEntries(url.searchParams)).toStrictEqual({
      client_id: 'id',
      redirect_uri: REDIRECT_URI,
      response_type: 'code',
      scope: GMAIL_READONLY_SCOPE,
      access_type: 'offline',
      prompt: 'consent',
      code_challenge: 'challenge',
      code_challenge_method: 'S256',
      state: 'state',
      login_hint: 'me@example.com',
    });
  });
});

describe(createPkce, () => {
  it('derives the challenge as the base64url SHA-256 of the verifier', () => {
    const pkce = createPkce();

    expect(pkce.challenge).toBe(crypto.createHash('sha256').update(pkce.verifier).digest('base64url'));
    expect(pkce.verifier).toMatch(/^[\w-]{43}$/);
  });

  it('creates a new verifier and state on each call', () => {
    const first = createPkce();
    const second = createPkce();

    expect(second.verifier).not.toBe(first.verifier);
    expect(second.state).not.toBe(first.state);
  });
});

describe(exchangeCode, () => {
  it('posts the code, verifier, redirect URI, and client, and returns the tokens', async () => {
    const token = createFakeGoogleToken({ accessToken: 'access' });

    await expect(
      exchangeCode({
        fetch: token.fetch,
        client: FAKE_CLIENT,
        code: FAKE_CODE,
        verifier: 'verifier',
        redirectUri: REDIRECT_URI,
      }),
    ).resolves.toStrictEqual({ accessToken: 'access', refreshToken: FAKE_REFRESH_TOKEN });
    expect(Object.fromEntries(token.requests[0] ?? [])).toMatchObject({
      code_verifier: 'verifier',
      redirect_uri: REDIRECT_URI,
    });
  });

  it("throws GoogleOAuthError with Google's error code when the exchange is refused", async () => {
    const token = createFakeGoogleToken({ accessToken: 'access' });
    token.refuse('invalid_client', 401);

    const exchange = exchangeCode({
      fetch: token.fetch,
      client: FAKE_CLIENT,
      code: FAKE_CODE,
      verifier: 'verifier',
      redirectUri: REDIRECT_URI,
    });

    await expect(exchange).rejects.toThrow(GoogleOAuthError);
    await expect(exchange).rejects.toMatchObject({
      code: 'invalid_client',
      status: 401,
      message: /refused the code exchange.*401 invalid_client/,
    });
  });

  it('throws when Google answers without a refresh token', async () => {
    const fetch = () => Promise.resolve(Response.json({ access_token: 'access' }));

    await expect(
      exchangeCode({ fetch, client: FAKE_CLIENT, code: FAKE_CODE, verifier: 'v', redirectUri: REDIRECT_URI }),
    ).rejects.toThrow('Google answered without a refresh token');
  });

  it('throws GoogleOAuthError when the endpoint cannot be reached', async () => {
    const fetch = () => Promise.reject(new TypeError('fetch failed'));

    await expect(
      exchangeCode({ fetch, client: FAKE_CLIENT, code: FAKE_CODE, verifier: 'v', redirectUri: REDIRECT_URI }),
    ).rejects.toThrow("Google's token endpoint cannot be reached: fetch failed");
  });
});

describe(refreshAccessToken, () => {
  it('posts the refresh token and client, and returns the access token and its lifetime', async () => {
    const token = createFakeGoogleToken({ accessToken: 'access', expiresInSeconds: 1200 });

    await expect(
      refreshAccessToken({ fetch: token.fetch, client: FAKE_CLIENT, refreshToken: FAKE_REFRESH_TOKEN }),
    ).resolves.toStrictEqual({ accessToken: 'access', expiresInSeconds: 1200 });
    expect(token.requests[0]?.get('grant_type')).toBe('refresh_token');
  });

  it('throws GoogleOAuthError with the status when the refresh is refused', async () => {
    const token = createFakeGoogleToken({ accessToken: 'access' });
    token.refuse('invalid_grant');

    await expect(
      refreshAccessToken({ fetch: token.fetch, client: FAKE_CLIENT, refreshToken: FAKE_REFRESH_TOKEN }),
    ).rejects.toMatchObject({ code: 'invalid_grant', status: 400, message: /refused the token refresh/ });
  });

  it.each([
    ['an access token', { expires_in: 3599 }, 'without an access token'],
    ['its lifetime', { access_token: 'access' }, "without the access token's lifetime"],
  ])('throws when Google answers without %s', async (_label, body, message) => {
    const fetch = () => Promise.resolve(Response.json(body));

    await expect(refreshAccessToken({ fetch, client: FAKE_CLIENT, refreshToken: 'r' })).rejects.toThrow(message);
  });
});

describe(parseClientFile, () => {
  it("reads a desktop client's id and secret", () => {
    const text = JSON.stringify({ installed: { client_id: 'id', client_secret: 'secret', token_uri: 'x' } });

    expect(parseClientFile(text)).toStrictEqual({ clientId: 'id', clientSecret: 'secret' });
  });

  it.each([
    ['text that is not JSON', 'nope', 'the client file is not JSON'],
    ['a web client', JSON.stringify({ web: { client_id: 'id' } }), 'the client file is a web client'],
    ['another object', JSON.stringify({ foo: 1 }), 'the client file is not a client file'],
    ['a client without a secret', JSON.stringify({ installed: { client_id: 'id' } }), 'installed.client_secret'],
  ])('rejects %s', (_name, text, message) => {
    expect(() => parseClientFile(text)).toThrow(ClientFileError);
    expect(() => parseClientFile(text)).toThrow(message);
  });
});
