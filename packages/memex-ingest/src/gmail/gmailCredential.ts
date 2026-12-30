import { isRecord } from '@williamthorsen/toolbelt.objects';
import type { SecretStore, WritableSecretStore } from '@williamthorsen/toolbelt.secrets/candidate';

import type { OAuthClient } from '../oauth/googleOAuth.ts';

/** The keychain service under which `auth gmail` stores each mailbox's credential, with the address as the account. */
export const GMAIL_CREDENTIAL_SERVICE = 'memex-ingest.gmail';

/** What a run needs to mint access tokens for a mailbox: the OAuth client and the refresh token that it was granted. */
export interface GmailCredential extends OAuthClient {
  readonly refreshToken: string;
}

/**
 * Reads a mailbox's credential, returning `undefined` when none is stored or the stored secret is not a credential:
 * invalid JSON, or an object without the three fields as non-empty strings. Throws `SecretStoreError` when the store
 * cannot be reached.
 */
export function readGmailCredential(store: SecretStore, account: string): GmailCredential | undefined {
  const secret = store.findSecret(queryFor(account));
  if (secret === undefined) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(secret);
  } catch {
    return undefined;
  }
  if (!isRecord(parsed)) return undefined;
  const { client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken } = parsed;
  if (!isNonEmptyString(clientId) || !isNonEmptyString(clientSecret) || !isNonEmptyString(refreshToken)) {
    return undefined;
  }
  return { clientId, clientSecret, refreshToken };
}

/**
 * Stores a mailbox's credential as JSON with Google's field names, replacing one already stored. Throws
 * `SecretStoreError` when the store cannot be reached and `UnstorableSecretError` for a value that it cannot store.
 */
export function writeGmailCredential(store: WritableSecretStore, account: string, credential: GmailCredential): void {
  const secret = JSON.stringify({
    client_id: credential.clientId,
    client_secret: credential.clientSecret,
    refresh_token: credential.refreshToken,
  });
  store.setSecret(queryFor(account), secret);
}

// region | Helpers

/** Reports whether a value is a string that is not empty. */
function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

/** Returns the keychain query of a mailbox; Gmail addresses ignore case, so the account is the lowercase address. */
function queryFor(account: string): { readonly service: string; readonly account: string } {
  return { service: GMAIL_CREDENTIAL_SERVICE, account: account.toLowerCase() };
}

// endregion | Helpers
