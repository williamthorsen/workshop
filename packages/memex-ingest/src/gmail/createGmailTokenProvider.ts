import type { SecretStore } from '@williamthorsen/toolbelt.secrets/candidate';

import { refreshAccessToken, type TokenFetch } from '../oauth/googleOAuth.ts';
import { GoogleOAuthError } from '../oauth/GoogleOAuthError.ts';
import { type GmailCredential, readGmailCredential } from './gmailCredential.ts';
import { GmailCredentialError } from './GmailCredentialError.ts';

/** What a token provider needs to mint access tokens for one mailbox. */
export interface GmailTokenProviderOptions {
  readonly account: string;
  /** Opens the store that holds the credential that `auth gmail` stored; throws `SecretStoreError` when it cannot. */
  readonly openStore: () => SecretStore;
  readonly fetch: TokenFetch;
  /** Returns the current time in milliseconds since the epoch. */
  readonly now: () => number;
}

/** The margin before its expiry at which a token is replaced, so that a request in flight at expiry still succeeds. */
export const TOKEN_EXPIRY_MARGIN_MS = 60_000;

/**
 * Creates the `getAccessToken` of a Gmail source. The first request reads the mailbox's credential, which the provider
 * keeps for its lifetime; each request returns the current access token, refreshing it once it is within
 * `TOKEN_EXPIRY_MARGIN_MS` of expiry, and concurrent requests share one refresh. A failed read or refresh is not kept,
 * so the next request tries again. Throws `GmailCredentialError` for a missing or unusable credential and for a refresh
 * that Google refuses, `SecretStoreError` when the store cannot be opened or read, and `GoogleOAuthError` when the
 * token endpoint cannot be reached, is rate-limited, or fails.
 */
export function createGmailTokenProvider(options: GmailTokenProviderOptions): () => Promise<string> {
  let credential: GmailCredential | undefined;
  let current: { readonly token: string; readonly expiresAt: number } | undefined;
  let pending: Promise<string> | undefined;

  /** Reads the credential on first use, then mints a token and records when to replace it. */
  async function refresh(): Promise<string> {
    credential ??= readCredential(options);
    const refreshed = await requestRefresh(options, credential);
    current = { token: refreshed.accessToken, expiresAt: options.now() + refreshed.expiresInSeconds * 1000 };
    return refreshed.accessToken;
  }

  /** Runs one refresh, clearing it once it settles; the `await` keeps the clearing after `pending` is assigned. */
  async function shareRefresh(): Promise<string> {
    try {
      return await refresh();
    } finally {
      pending = undefined;
    }
  }

  return () => {
    if (current !== undefined && options.now() < current.expiresAt - TOKEN_EXPIRY_MARGIN_MS) {
      return Promise.resolve(current.token);
    }
    pending ??= shareRefresh();
    return pending;
  };
}

// region | Helpers

/** Reports whether Google refused a refresh: a 4xx other than 429, which a later attempt does not fix. */
function isRefusal(error: unknown): error is GoogleOAuthError {
  return (
    error instanceof GoogleOAuthError &&
    error.status !== undefined &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 429
  );
}

/** Reads the mailbox's credential, throwing `GmailCredentialError` when none is stored or it is unusable. */
function readCredential(options: GmailTokenProviderOptions): GmailCredential {
  const credential = readGmailCredential(options.openStore(), options.account);
  if (credential === undefined) {
    throw new GmailCredentialError(options.account, `No usable Gmail credential is stored for ${options.account}`);
  }
  return credential;
}

/** Mints an access token, reporting a refusal as a `GmailCredentialError`. */
async function requestRefresh(options: GmailTokenProviderOptions, credential: GmailCredential) {
  try {
    return await refreshAccessToken({
      fetch: options.fetch,
      client: credential,
      refreshToken: credential.refreshToken,
    });
  } catch (error) {
    if (isRefusal(error))
      throw new GmailCredentialError(options.account, error.message.replace(/\.$/, ''), { cause: error });
    throw error;
  }
}

// endregion | Helpers
