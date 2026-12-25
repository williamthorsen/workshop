import { isRecord } from '@williamthorsen/toolbelt.objects';
import { describe, expect, it } from 'vitest';

import { createOnePasswordStore, type StoredSecret } from '../createOnePasswordStore.ts';
import type { FakeItem } from '../test-utils/createFakeOp.ts';
import {
  createStore,
  FIXTURE_USERNAME,
  present,
  presentWithMetadata,
  QUERY,
  readFixtureFields,
  SECRET,
  TITLE,
} from '../test-utils/storeFixtures.ts';

describe(createOnePasswordStore, () => {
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
});

// region | Helpers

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

/** Reads the stored secret, failing the test when it is not stored. */
function readStored(store: ReturnType<typeof createOnePasswordStore>): StoredSecret {
  const stored = store.readSecret(QUERY);
  if (stored === 'missing') throw new Error('the secret is not stored');

  return stored;
}

// endregion | Helpers
