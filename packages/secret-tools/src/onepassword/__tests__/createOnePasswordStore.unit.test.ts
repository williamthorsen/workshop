import { isRecord } from '@williamthorsen/toolbelt.objects';
import { SecretStoreError, UnstorableSecretError } from '@williamthorsen/toolbelt.secrets/candidate';
import { describe, expect, it } from 'vitest';

import { createOnePasswordStore } from '../createOnePasswordStore.ts';
import { fingerprintValue, formatPushRecord } from '../secretConsumers.ts';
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
const GITHUB = 'github:owner/repo/TOKEN';
const VERCEL = 'vercel:team/project/TOKEN';
const RECORD = '2026-12-23T12:00:00Z sha256:0123456789abcdef';
const CONSUMERS_SECTION = { id: 'consumers', label: 'Consumers' };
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
      expect(store.listSecrets()).toStrictEqual([{ consumers: [], metadata: METADATA, title: TITLE }]);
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
  });

  describe('addConsumer', () => {
    it('adds the consumer to a present item, keeping every other field, section, and tag', () => {
      const before = presentWithMetadata(TITLE);
      const { op, store } = createStore({ items: [before] });

      expect(store.addConsumer(QUERY, GITHUB)).toBe('added');

      const item = op.items[0];
      const fields = Array.isArray(item?.['fields']) ? item['fields'] : [];
      expect(fields).toStrictEqual([
        ...readFixtureFields(before),
        { section: CONSUMERS_SECTION, type: 'STRING', label: GITHUB, value: '' },
      ]);
      expect(item).toMatchObject({
        sections: [{ label: 'Meta' }, { id: 'metadata' }, CONSUMERS_SECTION],
        tags: ['probe-tag'],
      });
    });

    it('sends the item on stdin by its ID, keeping the value out of every argument vector', () => {
      const { op, store } = createStore({ items: [present(TITLE)] });

      store.addConsumer(QUERY, GITHUB);

      expect(op.calls.map(({ args }) => args)).toStrictEqual([
        ['item', 'list', '--vault', 'work', '--format', 'json'],
        ['item', 'get', `id-${TITLE}`, '--vault', 'work', '--format', 'json', '--reveal'],
        ['item', 'edit', `id-${TITLE}`, '--vault', 'work', '--format', 'json'],
      ]);
      expect(JSON.stringify(op.calls.map(({ args }) => args))).not.toContain(SECRET);
    });

    it('returns present for a consumer that the item has, keeping its push record and editing nothing', () => {
      const before = present(TITLE, SECRET, [{ address: GITHUB, record: RECORD }]);
      const { op, store } = createStore({ items: [before] });

      expect(store.addConsumer(QUERY, GITHUB)).toBe('present');
      expect(op.items).toStrictEqual([before]);
      expect(op.calls.map(({ args }) => args[1])).toStrictEqual(['list', 'get']);
    });

    it('returns missing when the secret is not stored', () => {
      const { op, store } = createStore({ items: [present('other')] });

      expect(store.addConsumer(QUERY, GITHUB)).toBe('missing');
      expect(op.calls).toHaveLength(1);
    });

    it('accepts an item whose credential is empty', () => {
      const { store } = createStore({ items: [present(TITLE, '')] });

      expect(store.addConsumer(QUERY, GITHUB)).toBe('added');
    });

    it('refuses an item that is not an API Credential item, leaving it unchanged', () => {
      const login: FakeItem = { category: 'LOGIN', fields: [{ id: 'password', value: 'x' }], id: 'id-1', title: TITLE };
      const { op, store } = createStore({ items: [login] });

      expect(() => store.addConsumer(QUERY, GITHUB)).toThrow(
        new SecretStoreError(
          '1Password: The item "token:me" in the vault "work" is not an API Credential item, so it was not changed.',
        ),
      );
      expect(op.items).toStrictEqual([login]);
    });

    it('fails on a duplicated title, writing nothing', () => {
      const { op, store } = createStore({ items: duplicated() });

      expect(() => store.addConsumer(QUERY, GITHUB)).toThrow(new SecretStoreError(DUPLICATE_MESSAGE));
      expect(op.calls).toHaveLength(1);
    });
  });

  describe('removeConsumer', () => {
    it('removes the consumer, keeping every other field, section, and tag', () => {
      const before = present(TITLE, SECRET, [{ address: GITHUB, record: RECORD }, { address: VERCEL }]);
      const { op, store } = createStore({ items: [before] });

      expect(store.removeConsumer(QUERY, GITHUB)).toBe('removed');

      const item = op.items[0];
      expect(item?.['fields']).toStrictEqual(readFixtureFields(before).filter((field) => field['label'] !== GITHUB));
      expect(item?.['sections']).toStrictEqual(before['sections']);
      expect(item?.['tags']).toStrictEqual(['probe-tag']);
      expect(JSON.stringify(op.calls.map(({ args }) => args))).not.toContain(SECRET);
    });

    it('removes a field whose label is not a valid address', () => {
      const { store } = createStore({ items: [present(TITLE, SECRET, [{ address: 'typed in the app' }])] });

      expect(store.removeConsumer(QUERY, 'typed in the app')).toBe('removed');
      expect(store.listSecrets()[0]?.consumers).toStrictEqual([]);
    });

    it('returns absent for a consumer that the item does not have, editing nothing', () => {
      const before = present(TITLE, SECRET, [{ address: GITHUB }]);
      const { op, store } = createStore({ items: [before] });

      expect(store.removeConsumer(QUERY, VERCEL)).toBe('absent');
      expect(op.items).toStrictEqual([before]);
      expect(op.calls.map(({ args }) => args[1])).toStrictEqual(['list', 'get']);
    });

    it('returns missing when the secret is not stored', () => {
      const { store } = createStore();

      expect(store.removeConsumer(QUERY, GITHUB)).toBe('missing');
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
          },
          title: TITLE,
        },
        { consumers: [], metadata: {}, title: 'other' },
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

    it('returns each consumer with its last push and whether it is behind the credential', () => {
      const current = formatPushRecord({ at: new Date('2026-12-23T12:00:00Z'), fingerprint: fingerprintValue(SECRET) });
      const stale = formatPushRecord({ at: new Date('2026-12-01T08:30:00Z'), fingerprint: fingerprintValue('old') });
      const consumers = [
        { address: GITHUB, record: current },
        { address: VERCEL, record: stale },
        { address: 'vercel:team/other/TOKEN' },
      ];
      const { store } = createStore({ items: [present(TITLE, SECRET, consumers)] });

      expect(store.listSecrets()[0]?.consumers).toStrictEqual([
        { address: GITHUB, behind: false, pushedAt: '2026-12-23T12:00:00Z' },
        { address: VERCEL, behind: true, pushedAt: '2026-12-01T08:30:00Z' },
        { address: 'vercel:team/other/TOKEN', behind: true, pushedAt: null },
      ]);
    });

    it('reports a consumer as behind once the credential is changed outside thor-secret', () => {
      const record = formatPushRecord({ at: new Date('2026-12-23T12:00:00Z'), fingerprint: fingerprintValue(SECRET) });
      const { op, store } = createStore({ items: [present(TITLE, SECRET, [{ address: GITHUB, record }])] });
      expect(store.listSecrets()[0]?.consumers[0]?.behind).toBe(false);

      // Edit the stored item directly, as an edit in the 1Password app would.
      const item = op.items[0];
      const fields = readFixtureFields(item ?? {}).map((field) =>
        field['id'] === 'credential' ? { ...field, value: 'edited-in-the-app' } : field,
      );
      if (item !== undefined) item['fields'] = fields;

      expect(store.listSecrets()[0]?.consumers[0]?.behind).toBe(true);
    });

    it('reports every consumer of an item without a credential value as behind', () => {
      const record = formatPushRecord({ at: new Date('2026-12-23T12:00:00Z'), fingerprint: fingerprintValue('') });
      const { store } = createStore({ items: [present(TITLE, '', [{ address: GITHUB, record }])] });

      expect(store.listSecrets()[0]?.consumers).toStrictEqual([
        { address: GITHUB, behind: true, pushedAt: '2026-12-23T12:00:00Z' },
      ]);
    });

    it('reports a field whose label is not a valid address and whose record does not parse', () => {
      const { store } = createStore({
        items: [present(TITLE, SECRET, [{ address: 'typed in the app', record: 'last week' }])],
      });

      expect(store.listSecrets()[0]?.consumers).toStrictEqual([
        { address: 'typed in the app', behind: true, pushedAt: null },
      ]);
    });

    it('never returns a fingerprint', () => {
      const record = formatPushRecord({ at: new Date('2026-12-23T12:00:00Z'), fingerprint: fingerprintValue(SECRET) });
      const { store } = createStore({ items: [present(TITLE, SECRET, [{ address: GITHUB, record }])] });

      expect(JSON.stringify(store.listSecrets())).not.toContain(fingerprintValue(SECRET));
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

      expect(store.listSecrets()).toStrictEqual([{ consumers: [], metadata: {}, title: TITLE }]);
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

/** Builds an item whose ID is derived from its title, with the consumers that it is given. */
function present(
  title: string,
  credential = SECRET,
  consumers: ReadonlyArray<{ address: string; record?: string }> = [],
): FakeItem {
  return createFakeItem({ consumers, credential, id: `id-${title}`, title });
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
