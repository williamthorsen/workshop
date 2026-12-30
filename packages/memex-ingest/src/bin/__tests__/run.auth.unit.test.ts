import { SecretStoreError, type WritableSecretStore } from '@williamthorsen/toolbelt.secrets/candidate';
import { describe, expect, it } from 'vitest';

import { GMAIL_CREDENTIAL_SERVICE, readGmailCredential } from '../../gmail/gmailCredential.ts';
import { createFakeGmail } from '../../gmail/test-utils/createFakeGmail.ts';
import { GOOGLE_TOKEN_URL } from '../../oauth/googleOAuth.ts';
import { GoogleOAuthError } from '../../oauth/GoogleOAuthError.ts';
import {
  createFakeGoogleToken,
  FAKE_CLIENT,
  FAKE_CODE,
  FAKE_REFRESH_TOKEN,
  type FakeGoogleToken,
} from '../../oauth/test-utils/createFakeGoogleToken.ts';
import { createMemorySecretStore } from '../../test-utils/createMemorySecretStore.ts';
import { REDIRECT_TIMEOUT_MS } from '../authGmail.ts';
import type { RunEffects } from '../run.ts';
import { createRunEffects } from '../test-utils/createRunEffects.ts';
import { runWithBuffers } from '../test-utils/runWithBuffers.ts';

const ACCOUNT = 'me@example.com';

const CLIENT_FILE = JSON.stringify({
  installed: { client_id: FAKE_CLIENT.clientId, client_secret: FAKE_CLIENT.clientSecret },
});

const REDIRECT_URI = 'http://127.0.0.1:5555/';

describe('memex-ingest auth gmail', () => {
  it('stores the client and the refresh token under the lowercase address after a granted consent', async () => {
    const google = createGoogle();

    const result = await authGmail(['Me@Example.com', '--client', 'client.json'], google);

    expect(result).toMatchObject({ exitCode: 0, stdout: `Stored the Gmail credential for ${ACCOUNT}.\n` });
    expect(readGmailCredential(google.store, ACCOUNT)).toStrictEqual({
      ...FAKE_CLIENT,
      refreshToken: FAKE_REFRESH_TOKEN,
    });
    expect(google.readPaths).toStrictEqual(['/store/client.json']);
  });

  it('prints and opens the consent URL with the challenge, the state, and the account as the hint', async () => {
    const google = createGoogle();

    const result = await authGmail([ACCOUNT, '--client', 'client.json'], google);

    const url = new URL(google.opened[0] ?? '');
    expect(result.stderr).toContain(`If the browser does not open, visit:\n${url.href}\n`);
    expect(url.searchParams.get('login_hint')).toBe(ACCOUNT);
    expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT_URI);
    expect(url.searchParams.get('state')).toBe(google.listenedWith[0]?.state);
    expect(google.listenedWith[0]?.timeoutMs).toBe(REDIRECT_TIMEOUT_MS);
    expect(google.token.requests[0]?.get('redirect_uri')).toBe(REDIRECT_URI);
  });

  it('replaces a stored credential', async () => {
    const google = createGoogle();
    google.store.setSecret({ service: GMAIL_CREDENTIAL_SERVICE, account: ACCOUNT }, 'stale');

    await authGmail([ACCOUNT, '--client', 'client.json'], google);

    expect(readGmailCredential(google.store, ACCOUNT)?.refreshToken).toBe(FAKE_REFRESH_TOKEN);
  });

  it('without --client, reuses the client of the stored credential', async () => {
    const google = createGoogle();
    google.store.setSecret(
      { service: GMAIL_CREDENTIAL_SERVICE, account: ACCOUNT },
      JSON.stringify({
        client_id: FAKE_CLIENT.clientId,
        client_secret: FAKE_CLIENT.clientSecret,
        refresh_token: 'old',
      }),
    );

    const result = await authGmail([ACCOUNT], google);

    expect(result.exitCode).toBe(0);
    expect(google.readPaths).toStrictEqual([]);
    expect(readGmailCredential(google.store, ACCOUNT)?.refreshToken).toBe(FAKE_REFRESH_TOKEN);
  });

  it('without --client or a stored client, exits 2 naming --client', async () => {
    const google = createGoogle();

    const result = await authGmail([ACCOUNT], google);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(`No OAuth client is stored for ${ACCOUNT}: give the client file with --client`);
    expect(google.opened).toStrictEqual([]);
  });

  it('exits 2 for a --client path that does not exist', async () => {
    const google = createGoogle({ clientFile: null });

    const result = await authGmail([ACCOUNT, '--client', 'missing.json'], google);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('--client missing.json: file not found');
  });

  it('exits 1 for a client file that is not a desktop client, before opening the browser', async () => {
    const google = createGoogle({ clientFile: JSON.stringify({ web: { client_id: 'id' } }) });

    const result = await authGmail([ACCOUNT, '--client', 'client.json'], google);

    expect(result).toMatchObject({
      exitCode: 1,
      stderr: expect.stringContaining('client.json: the client file is a web'),
    });
    expect(google.opened).toStrictEqual([]);
  });

  it('exits 2 for an account that is not an address', async () => {
    const result = await authGmail(['me', '--client', 'client.json'], createGoogle());

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain("me: give the mailbox's address");
  });

  it('stores nothing and exits 1 when Google grants access to another mailbox', async () => {
    const google = createGoogle({ grantedAddress: 'other@example.com' });

    const result = await authGmail([ACCOUNT, '--client', 'client.json'], google);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`Google granted access to other@example.com, not ${ACCOUNT}. Nothing was stored`);
    expect(readGmailCredential(google.store, ACCOUNT)).toBeUndefined();
  });

  it.each([
    ['is denied', new GoogleOAuthError('access_denied', 'Google did not grant access: access_denied.')],
    ['carries another state', new GoogleOAuthError(undefined, "The redirect's state does not match the request.")],
    ['does not arrive in time', new GoogleOAuthError(undefined, 'No redirect arrived within 5 minutes.')],
  ])('stores nothing and exits 1 when the redirect %s', async (_name, error) => {
    const google = createGoogle({ redirect: () => Promise.reject(error) });

    const result = await authGmail([ACCOUNT, '--client', 'client.json'], google);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(`memex-ingest auth gmail: ${error.message} Nothing was stored.\n`);
    expect(readGmailCredential(google.store, ACCOUNT)).toBeUndefined();
  });

  it('stores nothing and exits 1 when Google refuses the code exchange', async () => {
    const google = createGoogle();
    google.token.refuse('invalid_grant');

    const result = await authGmail([ACCOUNT, '--client', 'client.json'], google);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain(
      'memex-ingest auth gmail: Google refused the code exchange (400 invalid_grant). Nothing was stored.\n',
    );
    expect(readGmailCredential(google.store, ACCOUNT)).toBeUndefined();
  });

  it('exits 1 before opening the browser when the keychain cannot be opened', async () => {
    const google = createGoogle({
      createStore: () => {
        throw new SecretStoreError('The macOS keychain is available only on macOS.');
      },
    });

    const result = await authGmail([ACCOUNT, '--client', 'client.json'], google);

    expect(result).toMatchObject({ exitCode: 1, stderr: expect.stringContaining('available only on macOS') });
    expect(google.opened).toStrictEqual([]);
  });

  it('says that nothing was stored when the keychain refuses the write after the consent', async () => {
    const store = createMemorySecretStore();
    const refusing: WritableSecretStore = {
      ...store,
      setSecret: () => {
        throw new SecretStoreError('security answered 45');
      },
    };
    const google = createGoogle({ createStore: () => refusing });

    const result = await authGmail([ACCOUNT, '--client', 'client.json'], google);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('Google granted access, but the credential was not stored: security answered 45');
  });
});

// region | Helpers

/** The fakes of one `auth gmail` run, and what the run did with them. */
interface FakeGoogle {
  readonly effects: RunEffects;
  readonly listenedWith: { readonly state: string; readonly timeoutMs: number }[];
  readonly opened: string[];
  readonly readPaths: string[];
  readonly store: WritableSecretStore;
  readonly token: FakeGoogleToken;
}

/** Runs `memex-ingest auth gmail` with the given operands and flags against the fakes. */
function authGmail(args: readonly string[], google: FakeGoogle): ReturnType<typeof runWithBuffers> {
  return runWithBuffers(['auth', 'gmail', ...args], google.effects);
}

/**
 * Creates fakes of Google's token endpoint, the Gmail profile, the keychain, the client file in `/store`, and a
 * listener whose redirect delivers `FAKE_CODE` unless `redirect` settles otherwise.
 */
function createGoogle({
  clientFile = CLIENT_FILE,
  createStore,
  grantedAddress = ACCOUNT,
  redirect = () => Promise.resolve(FAKE_CODE),
}: {
  /** The client file's text, or `null` for a client file that does not exist. */
  readonly clientFile?: string | null;
  readonly createStore?: () => WritableSecretStore;
  readonly grantedAddress?: string;
  /** Creates the redirect's result when the command starts listening. */
  readonly redirect?: () => Promise<string>;
} = {}): FakeGoogle {
  const token = createFakeGoogleToken({ accessToken: 'granted-token' });
  const gmail = createFakeGmail({ token: 'granted-token', emailAddress: grantedAddress });
  const store = createMemorySecretStore();
  const listenedWith: FakeGoogle['listenedWith'] = [];
  const opened: string[] = [];
  const readPaths: string[] = [];

  const effects = createRunEffects('/store', {
    createStore: createStore ?? (() => store),
    fetch: (url, init) =>
      url === GOOGLE_TOKEN_URL
        ? token.fetch(url, { method: 'POST', headers: init.headers, body: init.body ?? '' })
        : gmail.fetch(url, init),
    listenForRedirect: (options) => {
      listenedWith.push(options);
      return Promise.resolve({ redirectUri: REDIRECT_URI, result: redirect() });
    },
    openUrl: (url) => {
      opened.push(url);
    },
    readFile: (file) => {
      readPaths.push(file);
      if (clientFile === null) return Promise.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
      return Promise.resolve(clientFile);
    },
  });
  return { effects, listenedWith, opened, readPaths, store, token };
}

// endregion | Helpers
