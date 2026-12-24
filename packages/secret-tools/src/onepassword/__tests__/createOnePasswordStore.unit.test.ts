import { isRecord } from '@williamthorsen/toolbelt.objects';
import { SecretStoreError, UnstorableSecretError } from '@williamthorsen/toolbelt.secrets/candidate';
import { describe, expect, it } from 'vitest';

import { createOnePasswordStore, type StoredSecret } from '../createOnePasswordStore.ts';
import {
  createFakeItem,
  createFakeOp,
  type FakeItem,
  type FakeOp,
  type FakeOpOptions,
} from '../test-utils/createFakeOp.ts';

const SECRET = 'SENTINEL-7f3a';
const TOKEN = 'ops_token';
const QUERY = { account: 'me', service: 'token' };
const TITLE = 'token:me';
/** The value of the `username` field in the recorded items of the fixtures. */
const FIXTURE_USERNAME = 'probe-user';
const DUPLICATE_MESSAGE =
  '1Password: 2 items in the vault "work" have the title "token:me". Rename or remove all but one.';

describe(createOnePasswordStore, () => {
  describe('findSecret', () => {
    it('returns undefined when an item does not have the title, listing only', () => {
      const { op, store } = createStore({ items: [present('other')] });

      expect(store.findSecret(QUERY)).toBeUndefined();
      expect(op.calls.map(({ args }) => args)).toStrictEqual([['item', 'list', '--vault', 'work', '--format', 'json']]);
    });

    it('lists, then reads the item by its ID', () => {
      const { op, store } = createStore({ items: [present('other'), present(TITLE)] });

      expect(store.findSecret(QUERY)).toBe(SECRET);
      expect(op.calls.map(({ args }) => args)).toStrictEqual([
        ['item', 'list', '--vault', 'work', '--format', 'json'],
        ['item', 'get', `id-${TITLE}`, '--vault', 'work', '--format', 'json', '--reveal'],
      ]);
    });

    it('fails on a duplicated title, naming it', () => {
      const { store } = createStore({ items: duplicated() });

      expect(() => store.findSecret(QUERY)).toThrow(new SecretStoreError(DUPLICATE_MESSAGE));
    });

    it.each([
      ['a different case', 'Token:me'],
      ['surrounding whitespace', ' token:me '],
      ['a longer title', 'token:me2'],
    ])('does not match a title with %s', (_label, title) => {
      const { store } = createStore({ items: [present(title)] });

      expect(store.findSecret(QUERY)).toBeUndefined();
    });

    it('matches the service alone for a query without an account', () => {
      const { store } = createStore({ items: [present('token')] });

      expect(store.findSecret({ service: 'token' })).toBe(SECRET);
    });

    it('fails on an item whose credential is empty, which is not an absent secret', () => {
      const { store } = createStore({ items: [createFakeItem({ credential: '', id: 'id-1', title: TITLE })] });

      expect(() => store.findSecret(QUERY)).toThrow(
        new SecretStoreError('1Password: The item "token:me" in the vault "work" does not have a credential.'),
      );
    });
  });

  describe('hasSecret', () => {
    it('reports an absent item', () => {
      expect(createStore().store.hasSecret(QUERY)).toBe(false);
    });

    it('reports a present item without reading it', () => {
      const { op, store } = createStore({ items: [present(TITLE)] });

      expect(store.hasSecret(QUERY)).toBe(true);
      expect(op.calls).toHaveLength(1);
    });

    it('fails on a duplicated title', () => {
      const { store } = createStore({ items: duplicated() });

      expect(() => store.hasSecret(QUERY)).toThrow(new SecretStoreError(DUPLICATE_MESSAGE));
    });
  });

  describe('deleteSecret', () => {
    it('returns false for an absent item, deleting nothing', () => {
      const { op, store } = createStore({ items: [present('other')] });

      expect(store.deleteSecret(QUERY)).toBe(false);
      expect(op.items).toHaveLength(1);
    });

    it('deletes a present item by its ID', () => {
      const { op, store } = createStore({ items: [present('other'), present(TITLE)] });

      expect(store.deleteSecret(QUERY)).toBe(true);
      expect(op.items.map((item) => item['title'])).toStrictEqual(['other']);
      expect(op.calls.at(-1)?.args).toStrictEqual(['item', 'delete', `id-${TITLE}`, '--vault', 'work']);
    });

    it('fails on a duplicated title, deleting nothing', () => {
      const { op, store } = createStore({ items: duplicated() });

      expect(() => store.deleteSecret(QUERY)).toThrow(new SecretStoreError(DUPLICATE_MESSAGE));
      expect(op.items).toHaveLength(2);
    });
  });

  describe('setSecret', () => {
    it('creates an API Credential item from a template on stdin when the title is absent', () => {
      const { op, store } = createStore();

      store.setSecret(QUERY, SECRET);

      expect(op.calls.at(-1)?.args).toStrictEqual(['item', 'create', '--vault', 'work', '--format', 'json', '-']);
      expect(op.items).toHaveLength(1);
      expect(op.items[0]).toMatchObject({ category: 'API_CREDENTIAL', title: TITLE });
      expect(store.findSecret(QUERY)).toBe(SECRET);
    });

    it('replaces the credential of a present item by its ID and keeps every other field', () => {
      const before = present(TITLE, 'old-value');
      const { op, store } = createStore({ items: [before] });

      store.setSecret(QUERY, SECRET);

      expect(op.calls.at(-1)?.args).toStrictEqual([
        'item',
        'edit',
        `id-${TITLE}`,
        '--vault',
        'work',
        '--format',
        'json',
      ]);
      expect(op.items).toHaveLength(1);
      expect(withoutCredential(op.items[0])).toStrictEqual(withoutCredential({ ...before, version: 3 }));
      expect(op.items[0]).toMatchObject({ sections: [{ label: 'Meta' }], tags: ['probe-tag'] });
      expect(store.findSecret(QUERY)).toBe(SECRET);
    });

    it('fails on a duplicated title, writing nothing', () => {
      const { op, store } = createStore({ items: duplicated() });

      expect(() => {
        store.setSecret(QUERY, SECRET);
      }).toThrow(new SecretStoreError(DUPLICATE_MESSAGE));
      expect(op.calls).toHaveLength(1);
    });

    it('refuses an empty secret before running op', () => {
      const { op, store } = createStore();

      expect(() => {
        store.setSecret(QUERY, '');
      }).toThrow(UnstorableSecretError);
      expect(op.calls).toStrictEqual([]);
    });

    it('leaves an item that is not an API Credential item unchanged', () => {
      const login: FakeItem = { category: 'LOGIN', fields: [{ id: 'password', value: 'x' }], id: 'id-1', title: TITLE };
      const { op, store } = createStore({ items: [login] });

      expect(() => {
        store.setSecret(QUERY, SECRET);
      }).toThrow(/is not an API Credential item/);
      expect(op.items).toStrictEqual([login]);
    });

    it.each([
      ['a new item', []],
      ['a present item', [present(TITLE, 'old-value')]],
    ])('keeps the value out of every argument vector for %s', (_label, items) => {
      const { op, store } = createStore({ items });

      store.setSecret(QUERY, SECRET);
      store.findSecret(QUERY);

      expect(JSON.stringify(op.calls.map(({ args }) => args))).not.toContain(SECRET);
      expect(op.calls.filter(({ options }) => options.stdin?.includes(SECRET))).toHaveLength(1);
    });
  });

  describe('setSecret with metadata', () => {
    const METADATA = {
      expiresOn: '2027-01-15',
      issuer: 'Example Inc.',
      renewalUrl: 'https://example.com/tokens',
      scope: 'read:all',
    };

    it('creates an item whose expiry and metadata section hold the values', () => {
      const { op, store } = createStore();

      store.setSecret(QUERY, SECRET, METADATA);

      expect(op.items[0]).toMatchObject({ sections: [{ id: 'metadata', label: 'Metadata' }] });
      expect(store.listSecrets()).toStrictEqual([{ consumers: [], metadata: METADATA, title: TITLE }]);
    });

    it('writes the expiry as the epoch of its local midnight, which op itself stores for a date', () => {
      const { op, store } = createStore();

      store.setSecret(QUERY, SECRET, { expiresOn: '2027-01-15' });

      const fields = op.items[0]?.['fields'];
      expect(fields).toContainEqual(
        expect.objectContaining({ id: 'expires', value: String(new Date(2027, 0, 15).getTime() / 1000) }),
      );
    });

    it('edits a present item without losing any other field, section, or tag', () => {
      const before = present(TITLE, 'old-value');
      const { op, store } = createStore({ items: [before] });

      store.setSecret(QUERY, SECRET, METADATA);

      const item = op.items[0];
      const fields = Array.isArray(item?.['fields']) ? item['fields'] : [];
      expect(fields).toStrictEqual(expect.arrayContaining(readFixtureFields(before).filter(isUnchangedByMetadata)));
      expect(item).toMatchObject({ sections: [{ label: 'Meta' }, { id: 'metadata' }], tags: ['probe-tag'] });
      expect(store.listSecrets()).toStrictEqual([
        { consumers: [], metadata: { ...METADATA, username: FIXTURE_USERNAME }, title: TITLE },
      ]);
    });

    it('keeps every metadata value that the command does not name', () => {
      const { store } = createStore({ items: [presentWithMetadata(TITLE)] });

      store.setSecret(QUERY, SECRET, { scope: 'write:all' });

      expect(store.listSecrets()).toStrictEqual([
        {
          consumers: [],
          metadata: {
            expiresOn: '2027-01-15',
            issuer: 'Example Inc.',
            renewalUrl: 'https://example.com/tokens',
            scope: 'write:all',
            username: FIXTURE_USERNAME,
          },
          title: TITLE,
        },
      ]);
    });

    it('replaces the existing metadata fields rather than adding a second of each', () => {
      const { op, store } = createStore({ items: [presentWithMetadata(TITLE)] });

      store.setSecret(QUERY, SECRET, { issuer: 'Other Inc.' });

      const fields = Array.isArray(op.items[0]?.['fields']) ? op.items[0]['fields'] : [];
      expect(fields.filter((field: unknown) => isRecord(field) && field['label'] === 'issuer')).toHaveLength(1);
    });

    it("writes the username to the category's own field, replacing the one that the item has", () => {
      const { op, store } = createStore({ items: [present(TITLE)] });

      store.setSecret(QUERY, SECRET, { username: 'AKIAEXAMPLE' });

      const fields = readFixtureFields(op.items[0] ?? {});
      expect(fields.filter((field) => field['id'] === 'username')).toStrictEqual([
        expect.objectContaining({ label: 'username', value: 'AKIAEXAMPLE' }),
      ]);
      expect(fields.filter((field) => field['id'] !== 'username')).toStrictEqual(
        readFixtureFields(present(TITLE)).filter((field) => field['id'] !== 'username'),
      );
      expect(store.readMetadata(QUERY)).toStrictEqual({ username: 'AKIAEXAMPLE' });
    });

    it('writes the username on a new item and appends the field to an item that lacks it', () => {
      const item = present('bare');
      const bare = { ...item, fields: readFixtureFields(item).filter((field) => field['id'] !== 'username') };
      const { store } = createStore({ items: [bare] });

      store.setSecret(QUERY, SECRET, { username: 'AKIANEW' });
      store.setSecret({ service: 'bare' }, SECRET, { username: 'AKIABARE' });

      expect(store.readMetadata(QUERY)).toStrictEqual({ username: 'AKIANEW' });
      expect(store.readMetadata({ service: 'bare' })).toStrictEqual({ username: 'AKIABARE' });
    });

    it('writes each setting to a field of the settings section, keeping the settings that it does not name', () => {
      const { op, store } = createStore({ items: [present(TITLE)] });

      store.setSecret(QUERY, SECRET, { settings: { profile: 'admin', region: 'ca-central-1' } });
      store.setSecret(QUERY, SECRET, { settings: { region: 'us-east-1' } });

      const item = op.items[0] ?? {};
      expect(item).toMatchObject({ sections: [{ label: 'Meta' }, { id: 'settings', label: 'Settings' }] });
      expect(readFixtureFields(item).filter((field) => field['label'] === 'region')).toStrictEqual([
        { label: 'region', section: { id: 'settings', label: 'Settings' }, type: 'STRING', value: 'us-east-1' },
      ]);
      expect(store.readMetadata(QUERY)).toStrictEqual({
        settings: { profile: 'admin', region: 'us-east-1' },
        username: FIXTURE_USERNAME,
      });
    });

    it('writes and keeps the fields that a rotation records', () => {
      const { store } = createStore({ items: [presentWithMetadata(TITLE)] });

      store.setSecret(QUERY, SECRET, { pendingRevocation: 'tok_old', rotatedWith: 'vercel-creator' });
      store.setSecret(QUERY, SECRET, { scope: 'write:all' });

      expect(store.listSecrets()[0]?.metadata).toMatchObject({
        pendingRevocation: 'tok_old',
        rotatedWith: 'vercel-creator',
        scope: 'write:all',
      });
    });
  });

  describe('readMetadata', () => {
    it('returns missing for a secret that is not stored', () => {
      const { store } = createStore({ items: [present('other')] });

      expect(store.readMetadata(QUERY)).toBe('missing');
    });

    it('reads the metadata without revealing the value, also of an item without a credential', () => {
      const { op, store } = createStore({ items: [presentWithMetadata(TITLE), present('blank', '')] });

      expect(store.readMetadata(QUERY)).toStrictEqual({
        expiresOn: '2027-01-15',
        issuer: 'Example Inc.',
        renewalUrl: 'https://example.com/tokens',
        scope: 'read:all',
        username: FIXTURE_USERNAME,
      });
      expect(store.readMetadata({ service: 'blank' })).toStrictEqual({ username: FIXTURE_USERNAME });
      expect(op.calls.some(({ args }) => args.includes('--reveal'))).toBe(false);
    });

    it('reads the settings section, ignoring an empty field and a field of another section with the same label', () => {
      const item = present(TITLE);
      const settings = { id: 'settings', label: 'Settings' };
      const { store } = createStore({
        items: [
          {
            ...item,
            fields: [
              ...readFixtureFields(item),
              { label: 'profile', section: settings, type: 'STRING', value: 'admin' },
              { label: 'user', section: settings, type: 'STRING', value: '' },
              { label: 'region', section: { id: 'other' }, type: 'STRING', value: 'us-east-1' },
            ],
          },
        ],
      });

      expect(store.readMetadata(QUERY)).toStrictEqual({ settings: { profile: 'admin' }, username: FIXTURE_USERNAME });
    });

    it('reads and writes a Settings section that the 1Password app created under a generated ID', () => {
      const item = present(TITLE);
      const appSection = { id: 'Section_abc', label: 'Settings' };
      const { op, store } = createStore({
        items: [
          {
            ...item,
            fields: [
              ...readFixtureFields(item),
              { label: 'profile', section: appSection, type: 'STRING', value: 'admin' },
            ],
            sections: [appSection],
          },
        ],
      });

      expect(store.readMetadata(QUERY)).toMatchObject({ settings: { profile: 'admin' } });

      store.setSecret(QUERY, SECRET, { settings: { profile: 'ops', region: 'us-east-1' } });

      expect(op.items[0]?.['sections']).toStrictEqual([appSection]);
      expect(store.readMetadata(QUERY)).toMatchObject({ settings: { profile: 'ops', region: 'us-east-1' } });
    });
  });

  describe('readSecret', () => {
    it('returns missing for a secret that is not stored', () => {
      const { store } = createStore({ items: [present('other')] });

      expect(store.readSecret(QUERY)).toBe('missing');
    });

    it('returns the value with the metadata and the consumer addresses, in one read of the item', () => {
      const item = presentWithMetadata(TITLE);
      const { op, store } = createStore({ items: [item] });
      store.addConsumer(QUERY, 'github:owner/repo/TOKEN');
      const before = op.calls.length;

      expect(store.readSecret(QUERY)).toStrictEqual({
        addresses: ['github:owner/repo/TOKEN'],
        consumers: [{ address: 'github:owner/repo/TOKEN', behind: true, pushedAt: null }],
        metadata: {
          expiresOn: '2027-01-15',
          issuer: 'Example Inc.',
          renewalUrl: 'https://example.com/tokens',
          scope: 'read:all',
          username: FIXTURE_USERNAME,
        },
        value: SECRET,
      });
      expect(op.calls.slice(before).map(({ args }) => args[1])).toStrictEqual(['list', 'get']);
    });

    it('fails on an item without a credential', () => {
      const { store } = createStore({ items: [present(TITLE, '')] });

      expect(() => store.readSecret(QUERY)).toThrow(SecretStoreError);
    });
  });

  describe('removePendingRevocation', () => {
    it('removes one entry, keeping the others and the value', () => {
      const { op, store } = createStore({ items: [present(TITLE)] });
      store.setSecret(QUERY, SECRET, { pendingRevocation: 'tok_1,tok_2' });

      expect(store.removePendingRevocation(QUERY, 'tok_1')).toBe('removed');

      expect(store.readSecret(QUERY)).toMatchObject({ metadata: { pendingRevocation: 'tok_2' }, value: SECRET });
      expect(JSON.stringify(op.calls.map(({ args }) => args))).not.toContain(SECRET);
    });

    it('removes the field with its last entry', () => {
      const { op, store } = createStore({ items: [present(TITLE)] });
      store.setSecret(QUERY, SECRET, { pendingRevocation: 'tok_1' });

      expect(store.removePendingRevocation(QUERY, 'tok_1')).toBe('removed');

      expect(readFixtureFields(op.items[0] ?? {}).some((field) => field['label'] === 'pending revocation')).toBe(false);
      expect(store.readSecret(QUERY)).toMatchObject({ metadata: {} });
    });

    it('returns absent for an entry that is not pending, editing nothing', () => {
      const { op, store } = createStore({ items: [present(TITLE)] });
      store.setSecret(QUERY, SECRET, { pendingRevocation: 'tok_1' });
      const before = op.calls.length;

      expect(store.removePendingRevocation(QUERY, 'tok_9')).toBe('absent');
      expect(op.calls.slice(before).map(({ args }) => args[1])).toStrictEqual(['list', 'get']);
    });

    it('returns missing when the secret is not stored', () => {
      const { store } = createStore();

      expect(store.removePendingRevocation(QUERY, 'tok_1')).toBe('missing');
    });
  });

  describe('restoreSecret', () => {
    it("restores the value and a rotation's metadata, keeping every other field", () => {
      const { op, store } = createStore({ items: [presentWithMetadata(TITLE)] });
      const original = op.items[0] ?? {};
      const previous = readStored(store);
      store.setSecret(QUERY, 'NEW-VALUE', {
        expiresOn: '2031-02-03',
        pendingRevocation: 'tok_old',
        rotatedWith: 'admin-token',
        username: 'AKIANEW',
      });

      expect(store.restoreSecret(QUERY, previous)).toBe('restored');

      expect(store.readSecret(QUERY)).toMatchObject({ metadata: previous.metadata, value: SECRET });
      const untouched = (item: FakeItem) => readFixtureFields(item).filter(isUnchangedByRotation);
      expect(untouched(op.items[0] ?? {})).toStrictEqual(untouched(original));
      expect(JSON.stringify(op.calls.map(({ args }) => args))).not.toContain(SECRET);
    });

    it('clears the metadata that the snapshot lacks', () => {
      const { op, store } = createStore({ items: [present(TITLE)] });
      const previous = readStored(store);
      store.setSecret(QUERY, 'NEW-VALUE', {
        expiresOn: '2031-02-03',
        pendingRevocation: 'tok_old',
        rotatedWith: 'admin-token',
        username: 'AKIANEW',
      });

      store.restoreSecret(QUERY, previous);

      expect(store.readSecret(QUERY)).toMatchObject({ metadata: previous.metadata, value: SECRET });
      const labels = readFixtureFields(op.items[0] ?? {}).map((field) => field['label']);
      expect(labels).not.toContain('pending revocation');
      expect(labels).not.toContain('rotated with');
    });

    it('returns missing when the secret is not stored', () => {
      const { store } = createStore();

      expect(store.restoreSecret(QUERY, { metadata: {}, value: SECRET })).toBe('missing');
    });
  });

  describe('listSecrets', () => {
    it('returns every item with its metadata, reading each without --reveal', () => {
      const { op, store } = createStore({ items: [presentWithMetadata(TITLE), present('other')] });

      expect(store.listSecrets()).toStrictEqual([
        {
          consumers: [],
          metadata: {
            expiresOn: '2027-01-15',
            issuer: 'Example Inc.',
            renewalUrl: 'https://example.com/tokens',
            scope: 'read:all',
            username: FIXTURE_USERNAME,
          },
          title: TITLE,
        },
        { consumers: [], metadata: { username: FIXTURE_USERNAME }, title: 'other' },
      ]);
      expect(op.calls.map(({ args }) => args)).toStrictEqual([
        ['item', 'list', '--vault', 'work', '--format', 'json'],
        ['item', 'get', `id-${TITLE}`, '--vault', 'work', '--format', 'json'],
        ['item', 'get', 'id-other', '--vault', 'work', '--format', 'json'],
      ]);
    });

    it('never returns a value, although op prints the credential without --reveal', () => {
      const { store } = createStore({ items: [presentWithMetadata(TITLE)] });

      expect(JSON.stringify(store.listSecrets())).not.toContain(SECRET);
    });

    it('lists both items that share a title', () => {
      const { store } = createStore({ items: duplicated() });

      expect(store.listSecrets().map(({ title }) => title)).toStrictEqual([TITLE, TITLE]);
    });

    it.each([
      ['unset', '0'],
      ['not a number', 'soon'],
    ])('leaves an expiry that is %s unset', (_label, value) => {
      const item = present(TITLE);
      const fields = readFixtureFields(item).map((field) => (field['id'] === 'expires' ? { ...field, value } : field));
      const { store } = createStore({ items: [{ ...item, fields }] });

      expect(store.listSecrets()).toStrictEqual([
        { consumers: [], metadata: { username: FIXTURE_USERNAME }, title: TITLE },
      ]);
    });

    it('returns an empty list for an empty vault', () => {
      expect(createStore().store.listSecrets()).toStrictEqual([]);
    });
  });

  describe('the token', () => {
    it('reaches every run of op and is resolved once', () => {
      let resolutionCount = 0;
      const op = createFakeOp({ items: [present(TITLE)] });
      const store = createOnePasswordStore({
        resolveToken: () => {
          resolutionCount += 1;

          return TOKEN;
        },
        runOp: op.runOp,
        vault: 'work',
      });

      store.findSecret(QUERY);
      store.hasSecret(QUERY);

      expect(resolutionCount).toBe(1);
      expect(op.calls.map(({ options }) => options.token)).toStrictEqual([TOKEN, TOKEN, TOKEN]);
      expect(JSON.stringify(op.calls.map(({ args }) => args))).not.toContain(TOKEN);
    });

    it.each([
      ['is not supplied', undefined],
      ['is blank', ' '],
    ])('fails without running op when it %s, naming auth set', (_label, token) => {
      const op = createFakeOp();
      const store = createOnePasswordStore({ resolveToken: () => token, runOp: op.runOp, vault: 'work' });

      expect(() => store.hasSecret(QUERY)).toThrow(
        new SecretStoreError(
          "1Password: The service account's token was not found. Store it with `thor-secret auth set`, or set OP_SERVICE_ACCOUNT_TOKEN.",
        ),
      );
      expect(op.calls).toStrictEqual([]);
    });

    it('is not resolved when the store is created', () => {
      expect(() =>
        createOnePasswordStore({
          resolveToken: () => {
            throw new Error('resolved');
          },
          runOp: createFakeOp().runOp,
          vault: 'work',
        }),
      ).not.toThrow();
    });
  });

  describe('failures of op', () => {
    it('reports a missing vault by the first line of stderr, without the log prefix', () => {
      const { store } = createStore({ vault: 'elsewhere' });

      expect(() => store.hasSecret(QUERY)).toThrow(
        new SecretStoreError(
          '1Password: "work" isn\'t a vault in this account. Specify the vault with its ID or name.',
        ),
      );
    });

    it('reports a failure that wrote nothing by the exit status', () => {
      const { store } = createStore({ failures: { 'item list': { status: 6, stderr: '' } } });

      expect(() => store.hasSecret(QUERY)).toThrow(
        new SecretStoreError('1Password: `op` exited 6 and reported nothing.'),
      );
    });

    it('reports a failed read and a failed delete by what op reported', () => {
      const failure = { status: 1, stderr: '[ERROR] 2026/12/23 05:00:56 Too many requests.\nRetry later.\n' };
      const { store } = createStore({
        failures: { 'item delete': failure, 'item get': failure },
        items: [present(TITLE)],
      });

      expect(() => store.findSecret(QUERY)).toThrow(new SecretStoreError('1Password: Too many requests.'));
      expect(() => store.deleteSecret(QUERY)).toThrow(new SecretStoreError('1Password: Too many requests.'));
    });

    it.each([
      ['create', []],
      ['edit', [present(TITLE, 'old-value')]],
    ])('withholds the stderr of a failed %s, which received the value', (command, items) => {
      const { store } = createStore({
        failures: { [`item ${command}`]: { status: 1, stderr: `[ERROR] invalid value ${SECRET}\n` } },
        items,
      });

      let thrown: unknown;
      try {
        store.setSecret(QUERY, SECRET);
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toStrictEqual(
        new SecretStoreError(
          '1Password: `op` exited 1 without storing the secret. Its report is withheld, since it may contain the secret.',
        ),
      );
      expect(String(thrown)).not.toContain(SECRET);
    });

    it('fails on output that is not JSON without quoting it', () => {
      const store = createOnePasswordStore({
        resolveToken: () => TOKEN,
        runOp: () => ({ status: 0, stderr: '', stdout: `not json ${SECRET}` }),
        vault: 'work',
      });

      expect(() => store.hasSecret(QUERY)).toThrow(
        new SecretStoreError('1Password: `op` printed output that is not JSON.'),
      );
    });

    it('propagates what runOp throws, such as an op that is not installed', () => {
      const store = createOnePasswordStore({
        resolveToken: () => TOKEN,
        runOp: () => {
          throw new SecretStoreError('The 1Password CLI (`op`) is not on PATH.');
        },
        vault: 'work',
      });

      expect(() => store.hasSecret(QUERY)).toThrow(new SecretStoreError('The 1Password CLI (`op`) is not on PATH.'));
    });
  });
});

// region | Helpers

/** Creates a store over a fake vault named `work`; the `vault` option names the vault that the fake holds instead. */
function createStore(options: FakeOpOptions = {}): { op: FakeOp; store: ReturnType<typeof createOnePasswordStore> } {
  const op = createFakeOp(options);

  return { op, store: createOnePasswordStore({ resolveToken: () => TOKEN, runOp: op.runOp, vault: 'work' }) };
}

/** Builds two items that have the queried title. */
function duplicated(): FakeItem[] {
  return [
    createFakeItem({ credential: SECRET, id: 'id-1', title: TITLE }),
    createFakeItem({ credential: 'another', id: 'id-2', title: TITLE }),
  ];
}

/** Returns whether a fixture field keeps its value when the metadata is written. */
function isUnchangedByMetadata(field: Record<string, unknown>): boolean {
  return field['id'] !== 'credential' && field['id'] !== 'expires';
}

/** Returns whether a fixture field is one that neither a rotation nor a restore writes. */
function isUnchangedByRotation(field: Record<string, unknown>): boolean {
  const label = field['label'];

  return (
    !['credential', 'expires', 'username'].includes(String(field['id'])) &&
    label !== 'pending revocation' &&
    label !== 'rotated with'
  );
}

/** Builds an item whose ID is derived from its title. */
function present(title: string, credential = SECRET): FakeItem {
  return createFakeItem({ credential, id: `id-${title}`, title });
}

/** Builds an item with an expiry and every metadata value, whose ID is derived from its title. */
function presentWithMetadata(title: string): FakeItem {
  return createFakeItem({ credential: SECRET, id: `id-${title}`, title, withMetadata: true });
}

/** Returns an item's fields that are objects. */
function readFixtureFields(item: FakeItem): Array<Record<string, unknown>> {
  const fields = item['fields'];

  return Array.isArray(fields) ? fields.filter(isRecord) : [];
}

/** Reads the stored secret, failing the test when it is not stored. */
function readStored(store: ReturnType<typeof createOnePasswordStore>): StoredSecret {
  const stored = store.readSecret(QUERY);
  if (stored === 'missing') throw new Error('the secret is not stored');

  return stored;
}

/** Returns an item with its credential's value removed, for comparing everything else. */
function withoutCredential(item: FakeItem | undefined): unknown {
  const fields = Array.isArray(item?.['fields']) ? item['fields'] : [];

  return {
    ...item,
    fields: fields.map((field: unknown) =>
      typeof field === 'object' && field !== null && 'id' in field && field.id === 'credential'
        ? { ...field, value: undefined }
        : field,
    ),
  };
}

// endregion | Helpers
