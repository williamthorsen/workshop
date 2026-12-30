import { describe, expect, it } from 'vitest';

import { createMemorySecretStore } from '../../test-utils/createMemorySecretStore.ts';
import { GMAIL_CREDENTIAL_SERVICE, readGmailCredential, writeGmailCredential } from '../gmailCredential.ts';

const CREDENTIAL = { clientId: 'id', clientSecret: 'secret', refreshToken: 'refresh' };

describe(readGmailCredential, () => {
  it('reads back a credential written under the same address, ignoring case', () => {
    const store = createMemorySecretStore();

    writeGmailCredential(store, 'Me@Example.com', CREDENTIAL);

    expect(readGmailCredential(store, 'me@example.COM')).toStrictEqual(CREDENTIAL);
  });

  it('returns undefined when no credential is stored', () => {
    expect(readGmailCredential(createMemorySecretStore(), 'me@example.com')).toBeUndefined();
  });

  it.each([
    ['text that is not JSON', 'nope'],
    ['an object without a refresh token', JSON.stringify({ client_id: 'id', client_secret: 'secret' })],
    ['an empty field', JSON.stringify({ client_id: '', client_secret: 'secret', refresh_token: 'refresh' })],
  ])('returns undefined for a stored secret that is %s', (_name, secret) => {
    const store = createMemorySecretStore();
    store.setSecret({ service: GMAIL_CREDENTIAL_SERVICE, account: 'me@example.com' }, secret);

    expect(readGmailCredential(store, 'me@example.com')).toBeUndefined();
  });
});

describe(writeGmailCredential, () => {
  it("stores JSON with Google's field names under the lowercase address", () => {
    const store = createMemorySecretStore();

    writeGmailCredential(store, 'Me@Example.com', CREDENTIAL);

    const secret = store.findSecret({ service: GMAIL_CREDENTIAL_SERVICE, account: 'me@example.com' });
    expect(JSON.parse(secret ?? '')).toStrictEqual({
      client_id: 'id',
      client_secret: 'secret',
      refresh_token: 'refresh',
    });
  });
});
