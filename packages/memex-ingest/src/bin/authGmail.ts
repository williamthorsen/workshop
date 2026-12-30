import path from 'node:path';

import { UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { isMissingPathError } from '@williamthorsen/toolbelt.errors/candidate';
import {
  SecretStoreError,
  UnstorableSecretError,
  type WritableSecretStore,
} from '@williamthorsen/toolbelt.secrets/candidate';

import { createGmailClient } from '../gmail/createGmailClient.ts';
import { readGmailCredential, writeGmailCredential } from '../gmail/gmailCredential.ts';
import { ClientFileError } from '../oauth/ClientFileError.ts';
import {
  buildAuthorizationUrl,
  createPkce,
  exchangeCode,
  type OAuthClient,
  parseClientFile,
} from '../oauth/googleOAuth.ts';
import { GoogleOAuthError } from '../oauth/GoogleOAuthError.ts';
import type { RunEffects } from './run.ts';

/** How long `auth gmail` waits for the person to consent in the browser. */
export const REDIRECT_TIMEOUT_MS = 5 * 60_000;

/** The options of `memex-ingest auth gmail`. */
export interface AuthGmailOptions {
  /** The mailbox's address, which the consented account must match. */
  readonly account: string;
  /** The OAuth client file's path, relative to the working directory, when one is given. */
  readonly clientPath: string | undefined;
  readonly effects: RunEffects;
  /** Receives the consent URL while the command waits for the redirect. */
  readonly stderr: Writer;
}

/** What `memex-ingest auth gmail` did, or the anticipated failure that stopped it, which exits 1. */
export type AuthGmailResult =
  { readonly kind: 'failed'; readonly message: string } | { readonly kind: 'stored'; readonly account: string };

/**
 * Runs Google's installed-app OAuth flow for a mailbox and stores the resulting credential in the keychain. The store
 * is opened first, so that a platform without a keychain is reported before the browser opens. Throws a `UsageError`
 * for an account that is not an address, a `--client` path that does not exist, or a missing client. Nothing is
 * stored unless Google grants access to the account that the command names.
 */
export async function authorizeGmail(options: AuthGmailOptions): Promise<AuthGmailResult> {
  const { account, clientPath, effects, stderr } = options;
  if (!account.includes('@')) throw new UsageError(`${account}: give the mailbox's address, such as me@example.com`);

  let store: WritableSecretStore;
  let client: OAuthClient;
  try {
    store = effects.createStore();
    client = await resolveClient(store, account, clientPath, effects);
  } catch (error) {
    if (error instanceof ClientFileError) return { kind: 'failed', message: `${clientPath}: ${error.message}` };
    if (error instanceof SecretStoreError) return { kind: 'failed', message: describeError(error) };
    throw error;
  }

  const pkce = createPkce();
  const listener = await effects.listenForRedirect({ state: pkce.state, timeoutMs: REDIRECT_TIMEOUT_MS });
  const url = buildAuthorizationUrl({
    clientId: client.clientId,
    redirectUri: listener.redirectUri,
    challenge: pkce.challenge,
    state: pkce.state,
    loginHint: account,
  });
  stderr.write(`Opening Google's consent page for ${account}. If the browser does not open, visit:\n${url}\n`);
  effects.openUrl(url);

  let refreshToken: string;
  let grantedAddress: string;
  try {
    const code = await listener.result;
    const tokens = await exchangeCode({
      fetch: effects.fetch,
      client,
      code,
      verifier: pkce.verifier,
      redirectUri: listener.redirectUri,
    });
    refreshToken = tokens.refreshToken;
    grantedAddress = await readGrantedAddress(tokens.accessToken, effects);
  } catch (error) {
    if (error instanceof GoogleOAuthError) return { kind: 'failed', message: `${error.message} Nothing was stored.` };
    throw error;
  }

  if (grantedAddress.toLowerCase() !== account.toLowerCase()) {
    const message = `Google granted access to ${grantedAddress}, not ${account}. Nothing was stored;`;
    return { kind: 'failed', message: `${message} run the command again and choose ${account}.` };
  }

  try {
    writeGmailCredential(store, account, { ...client, refreshToken });
  } catch (error) {
    if (error instanceof SecretStoreError || error instanceof UnstorableSecretError) {
      const message = `Google granted access, but the credential was not stored: ${describeError(error)}.`;
      return { kind: 'failed', message: `${message} Run the command again to retry.` };
    }
    throw error;
  }
  return { kind: 'stored', account: account.toLowerCase() };
}

// region | Helpers

/**
 * Reads the address of the mailbox to which an access token grants access, reporting a failure to read it as a
 * `GoogleOAuthError`.
 */
async function readGrantedAddress(accessToken: string, effects: RunEffects): Promise<string> {
  const gmail = createGmailClient({ getAccessToken: () => Promise.resolve(accessToken), fetch: effects.fetch });
  try {
    return (await gmail.getProfile()).emailAddress;
  } catch (error) {
    throw new GoogleOAuthError(undefined, `The granted mailbox's address cannot be read: ${describeError(error)}.`, {
      cause: error,
    });
  }
}

/**
 * Returns the OAuth client from the file that `--client` names, or else the client of the mailbox's stored
 * credential. A path that does not exist and a missing client are usage errors.
 */
async function resolveClient(
  store: WritableSecretStore,
  account: string,
  clientPath: string | undefined,
  effects: RunEffects,
): Promise<OAuthClient> {
  if (clientPath === undefined) {
    const stored = readGmailCredential(store, account);
    if (stored === undefined) {
      throw new UsageError(`No OAuth client is stored for ${account}: give the client file with --client <path>`);
    }
    return { clientId: stored.clientId, clientSecret: stored.clientSecret };
  }
  let text: string;
  try {
    text = await effects.readFile(path.resolve(effects.cwd(), clientPath));
  } catch (error) {
    if (isMissingPathError(error)) throw new UsageError(`--client ${clientPath}: file not found`);
    throw new ClientFileError(`cannot be read: ${describeError(error)}`, { cause: error });
  }
  return parseClientFile(text);
}

// endregion | Helpers
