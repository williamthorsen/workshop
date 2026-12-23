import { SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';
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
const QUERY = { account: 'me', service: 'token' };
const TITLE = 'token:me';
const GITHUB = 'github:owner/repo/TOKEN';
const VERCEL = 'vercel:team/project/TOKEN';
const RECORD = '2026-12-23T12:00:00Z sha256:0123456789abcdef';
const CONSUMERS_SECTION = { id: 'consumers', label: 'Consumers' };
const DUPLICATE_MESSAGE =
  '1Password: 2 items in the vault "work" have the title "token:me". Rename or remove all but one.';

describe('the consumers of createOnePasswordStore', () => {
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

      editCredentialInPlace(op, 'edited-in-the-app');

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
  });
});

// region | Helpers

/** Creates a store over a fake vault named `work`. */
function createStore(options: FakeOpOptions = {}): { op: FakeOp; store: ReturnType<typeof createOnePasswordStore> } {
  const op = createFakeOp(options);

  return { op, store: createOnePasswordStore({ resolveToken: () => 'ops_token', runOp: op.runOp, vault: 'work' }) };
}

/** Builds two items that have the queried title. */
function duplicated(): FakeItem[] {
  return [
    createFakeItem({ credential: SECRET, id: 'id-1', title: TITLE }),
    createFakeItem({ credential: 'another', id: 'id-2', title: TITLE }),
  ];
}

/** Replaces the credential of the vault's first item in place, as an edit in the 1Password app would. */
function editCredentialInPlace(op: FakeOp, value: string): void {
  const item = op.items[0];
  if (item === undefined) throw new Error('The vault does not hold an item.');

  item['fields'] = readFixtureFields(item).map((field) => (field['id'] === 'credential' ? { ...field, value } : field));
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

  return Array.isArray(fields)
    ? fields.filter((field): field is Record<string, unknown> => typeof field === 'object')
    : [];
}

// endregion | Helpers
