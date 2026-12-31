import { type SecretStore, SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';
import { describe, expect, it } from 'vitest';

import { GoogleOAuthError } from '../../oauth/GoogleOAuthError.ts';
import {
  createFakeGoogleToken,
  FAKE_CLIENT,
  FAKE_REFRESH_TOKEN,
} from '../../oauth/test-utils/createFakeGoogleToken.ts';
import { createMemorySecretStore } from '../../test-utils/createMemorySecretStore.ts';
import { createGmailTokenProvider } from '../createGmailTokenProvider.ts';
import { writeGmailCredential } from '../gmailCredential.ts';
import { GmailCredentialError } from '../GmailCredentialError.ts';

const ACCOUNT = 'me@example.com';
const ADVICE = `memex-ingest auth gmail ${ACCOUNT}`;

describe(createGmailTokenProvider, () => {
  it('reuses a token before its expiry margin and replaces it within the margin', async () => {
    const clock = { now: 0 };
    const token = createFakeGoogleToken({ accessToken: 'access', expiresInSeconds: 3600 });
    const getAccessToken = createProvider({ fetch: token.fetch, now: () => clock.now });

    await expect(getAccessToken()).resolves.toBe('access');
    clock.now = 3_539_000;
    await getAccessToken();
    expect(token.requests).toHaveLength(1);

    clock.now = 3_540_000;
    await getAccessToken();
    expect(token.requests).toHaveLength(2);
    expect(Object.fromEntries(token.requests[1] ?? [])).toStrictEqual({
      grant_type: 'refresh_token',
      refresh_token: FAKE_REFRESH_TOKEN,
      client_id: FAKE_CLIENT.clientId,
      client_secret: FAKE_CLIENT.clientSecret,
    });
  });

  it('makes one request for concurrent callers', async () => {
    const token = createFakeGoogleToken({ accessToken: 'access' });
    const getAccessToken = createProvider({ fetch: token.fetch });

    const tokens = await Promise.all(Array.from({ length: 10 }, () => getAccessToken()));

    expect(tokens).toStrictEqual(Array.from({ length: 10 }, () => 'access'));
    expect(token.requests).toHaveLength(1);
  });

  it('reads the store once, and not until the first request', async () => {
    const store = seededStore();
    let opened = 0;
    const getAccessToken = createProvider({
      openStore: () => {
        opened += 1;
        return store;
      },
      expiresInSeconds: 1,
    });
    expect(opened).toBe(0);

    await getAccessToken();
    await getAccessToken();

    expect(opened).toBe(1);
  });

  it.each([
    ['is missing', createMemorySecretStore()],
    ['is not a credential', storeWith('{"client_id": "id"}')],
  ])('throws GmailCredentialError naming auth gmail when the credential %s', async (_label, store) => {
    const getAccessToken = createProvider({ openStore: () => store });

    const request = getAccessToken();

    await expect(request).rejects.toThrow(GmailCredentialError);
    await expect(request).rejects.toThrow(ADVICE);
  });

  it('throws GmailCredentialError naming auth gmail when Google refuses the refresh', async () => {
    const token = createFakeGoogleToken({ accessToken: 'access' });
    token.refuse('invalid_grant', 400);
    const getAccessToken = createProvider({ fetch: token.fetch });

    const request = getAccessToken();

    await expect(request).rejects.toThrow(GmailCredentialError);
    await expect(request).rejects.toThrow(/refused the token refresh \(400 invalid_grant\).*memex-ingest auth gmail/);
  });

  it.each([
    ['a 429', 429],
    ['a 5xx', 503],
  ])(
    'throws GoogleOAuthError without the advice for %s, and tries again on the next request',
    async (_label, status) => {
      const token = createFakeGoogleToken({ accessToken: 'access' });
      token.refuse('temporarily_unavailable', status);
      const getAccessToken = createProvider({ fetch: token.fetch });

      const failed = getAccessToken();
      await expect(failed).rejects.toThrow(GoogleOAuthError);
      await expect(failed).rejects.not.toThrow('auth gmail');

      token.accept();
      await expect(getAccessToken()).resolves.toBe('access');
    },
  );

  it('throws GoogleOAuthError without the advice when the endpoint cannot be reached', async () => {
    const getAccessToken = createProvider({ fetch: () => Promise.reject(new TypeError('fetch failed')) });

    const request = getAccessToken();

    await expect(request).rejects.toThrow("Google's token endpoint cannot be reached: fetch failed");
    await expect(request).rejects.not.toThrow('auth gmail');
  });

  it("throws the store's error without the advice when the keychain cannot be reached, and reads it again later", async () => {
    let reachable = false;
    const store = seededStore();
    const getAccessToken = createProvider({
      openStore: () => {
        if (!reachable) throw new SecretStoreError('security answered 45');
        return store;
      },
    });

    const request = getAccessToken();
    await expect(request).rejects.toThrow(SecretStoreError);
    await expect(request).rejects.not.toThrow('auth gmail');

    reachable = true;
    await expect(getAccessToken()).resolves.toBe('access');
  });

  it('never puts the client secret or the refresh token in an error', async () => {
    const token = createFakeGoogleToken({ accessToken: 'access' });
    token.refuse('invalid_client', 401);
    const getAccessToken = createProvider({ fetch: token.fetch });

    const request = getAccessToken();

    await expect(request).rejects.toThrow(GmailCredentialError);
    await expect(request).rejects.not.toThrow(FAKE_CLIENT.clientSecret);
    await expect(request).rejects.not.toThrow(FAKE_REFRESH_TOKEN);
  });
});

// region | Helpers

/** Creates a provider for `ACCOUNT` over a seeded store and a fake endpoint, with any option replaced. */
function createProvider(
  overrides: {
    readonly openStore?: () => SecretStore;
    readonly fetch?: ReturnType<typeof createFakeGoogleToken>['fetch'];
    readonly now?: () => number;
    readonly expiresInSeconds?: number;
  } = {},
) {
  const store = seededStore();
  return createGmailTokenProvider({
    account: ACCOUNT,
    openStore: overrides.openStore ?? (() => store),
    fetch:
      overrides.fetch ??
      createFakeGoogleToken({ accessToken: 'access', expiresInSeconds: overrides.expiresInSeconds ?? 3599 }).fetch,
    now: overrides.now ?? (() => 0),
  });
}

/** Returns a store that holds the fake client's credential for `ACCOUNT`. */
function seededStore(): SecretStore {
  const store = createMemorySecretStore();
  writeGmailCredential(store, ACCOUNT, { ...FAKE_CLIENT, refreshToken: FAKE_REFRESH_TOKEN });
  return store;
}

/** Returns a store that holds the given secret for `ACCOUNT`. */
function storeWith(secret: string): SecretStore {
  const store = createMemorySecretStore();
  store.setSecret({ service: 'memex-ingest.gmail', account: ACCOUNT }, secret);
  return store;
}

// endregion | Helpers
