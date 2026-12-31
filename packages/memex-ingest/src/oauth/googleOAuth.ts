import crypto from 'node:crypto';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';

import { ClientFileError } from './ClientFileError.ts';
import { GoogleOAuthError } from './GoogleOAuthError.ts';

/** The endpoint at which a person consents to a client's access. */
export const GOOGLE_AUTHORIZATION_URL = 'https://accounts.google.com/o/oauth2/v2/auth';

/** The endpoint that exchanges an authorization code or a refresh token for tokens. */
export const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';

/** The scope that lets a client read a mailbox and nothing more. */
export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';

/** The id and secret of a Google OAuth client for a desktop app. */
export interface OAuthClient {
  readonly clientId: string;
  readonly clientSecret: string;
}

/** A PKCE verifier, its S256 challenge, and the `state` that ties a redirect to the request that caused it. */
export interface Pkce {
  readonly verifier: string;
  readonly challenge: string;
  readonly state: string;
}

/** The subset of `fetch` with which a token request POSTs a form; the global `fetch` satisfies it. */
export type TokenFetch = (
  url: string,
  init: { readonly method: 'POST'; readonly headers: Record<string, string>; readonly body: string },
) => Promise<Response>;

/** An access token that a refresh minted, and the seconds for which Google states that it is valid. */
export interface RefreshedToken {
  readonly accessToken: string;
  readonly expiresInSeconds: number;
}

/** The tokens that a code exchange returns. */
export interface OAuthTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
}

/** Builds the consent URL for read-only Gmail access, with offline access so that Google issues a refresh token. */
export function buildAuthorizationUrl(options: {
  readonly clientId: string;
  readonly redirectUri: string;
  readonly challenge: string;
  readonly state: string;
  readonly loginHint: string;
}): string {
  const url = new URL(GOOGLE_AUTHORIZATION_URL);
  url.search = new URLSearchParams({
    client_id: options.clientId,
    redirect_uri: options.redirectUri,
    response_type: 'code',
    scope: GMAIL_READONLY_SCOPE,
    access_type: 'offline',
    // Google issues a refresh token only on a consent, and not when it reuses an earlier grant.
    prompt: 'consent',
    code_challenge: options.challenge,
    code_challenge_method: 'S256',
    state: options.state,
    login_hint: options.loginHint,
  }).toString();
  return url.href;
}

/** Creates a random PKCE verifier with its S256 challenge, and a random `state`. */
export function createPkce(): Pkce {
  const verifier = crypto.randomBytes(32).toString('base64url');
  const challenge = crypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge, state: crypto.randomBytes(16).toString('base64url') };
}

/**
 * Exchanges an authorization code for tokens at Google's token endpoint. Throws `GoogleOAuthError` when the endpoint
 * cannot be reached, refuses the exchange, or answers without a refresh token.
 */
export async function exchangeCode(options: {
  readonly fetch: TokenFetch;
  readonly client: OAuthClient;
  readonly code: string;
  readonly verifier: string;
  readonly redirectUri: string;
}): Promise<OAuthTokens> {
  const form = new URLSearchParams({
    grant_type: 'authorization_code',
    code: options.code,
    code_verifier: options.verifier,
    redirect_uri: options.redirectUri,
    client_id: options.client.clientId,
    client_secret: options.client.clientSecret,
  });
  const body = await requestToken(options.fetch, form, 'code exchange');
  const accessToken = readOptionalString(body, 'access_token');
  if (accessToken === undefined) throw new GoogleOAuthError(undefined, 'Google answered without an access token.');
  const refreshToken = readOptionalString(body, 'refresh_token');
  if (refreshToken === undefined) throw new GoogleOAuthError(undefined, 'Google answered without a refresh token.');
  return { accessToken, refreshToken };
}

/**
 * Reads the client id and secret from the JSON that Google Cloud console downloads for a desktop client, which nests
 * them under `installed`. Throws `ClientFileError` for anything else, such as the `web` client of a web application.
 */
export function parseClientFile(text: string): OAuthClient {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ClientFileError('the client file is not JSON');
  }
  if (!isRecord(parsed)) throw new ClientFileError('the client file is not a JSON object');
  const installed = parsed['installed'];
  if (!isRecord(installed)) {
    const kind = isRecord(parsed['web']) ? 'a web client' : 'not a client file';
    throw new ClientFileError(`the client file is ${kind}; create an OAuth client of type Desktop app`);
  }
  const clientId = readOptionalString(installed, 'client_id');
  if (clientId === undefined) throw new ClientFileError('the client file lacks installed.client_id');
  const clientSecret = readOptionalString(installed, 'client_secret');
  if (clientSecret === undefined) throw new ClientFileError('the client file lacks installed.client_secret');
  return { clientId, clientSecret };
}

/**
 * Mints an access token from a refresh token at Google's token endpoint. Throws `GoogleOAuthError` when the endpoint
 * cannot be reached, refuses the refresh, or answers without an access token or its lifetime.
 */
export async function refreshAccessToken(options: {
  readonly fetch: TokenFetch;
  readonly client: OAuthClient;
  readonly refreshToken: string;
}): Promise<RefreshedToken> {
  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: options.refreshToken,
    client_id: options.client.clientId,
    client_secret: options.client.clientSecret,
  });
  const body = await requestToken(options.fetch, form, 'token refresh');
  const accessToken = readOptionalString(body, 'access_token');
  if (accessToken === undefined) throw new GoogleOAuthError(undefined, 'Google answered without an access token.');
  const expiresIn = isRecord(body) ? body['expires_in'] : undefined;
  if (typeof expiresIn !== 'number' || !Number.isFinite(expiresIn) || expiresIn <= 0) {
    throw new GoogleOAuthError(undefined, "Google answered without the access token's lifetime.");
  }
  return { accessToken, expiresInSeconds: expiresIn };
}

// region | Helpers

/** Returns a response's JSON body, or `undefined` for a body that is not JSON. */
async function readJsonBody(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

/** Returns a non-empty string field of a value that is a record, or `undefined` otherwise. */
function readOptionalString(value: unknown, key: string): string | undefined {
  const field = isRecord(value) ? value[key] : undefined;
  return typeof field === 'string' && field !== '' ? field : undefined;
}

/**
 * POSTs a form to Google's token endpoint and returns the JSON body of a 2xx response. Throws `GoogleOAuthError`, with
 * the HTTP status of a refusal, when the endpoint cannot be reached or does not answer 2xx; `operation` names the
 * request in the message.
 */
async function requestToken(tokenFetch: TokenFetch, form: URLSearchParams, operation: string): Promise<unknown> {
  let response;
  try {
    response = await tokenFetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
  } catch (error) {
    throw new GoogleOAuthError(undefined, `Google's token endpoint cannot be reached: ${describeError(error)}.`, {
      cause: error,
    });
  }
  const body = await readJsonBody(response);
  if (!response.ok) {
    const code = readOptionalString(body, 'error');
    const description = readOptionalString(body, 'error_description') ?? response.statusText;
    const status = `${response.status}${code === undefined ? '' : ` ${code}`}`;
    const message = `Google refused the ${operation} (${status})${description === '' ? '' : `: ${description}`}.`;
    throw new GoogleOAuthError(code, message, { status: response.status });
  }
  return body;
}

// endregion | Helpers
