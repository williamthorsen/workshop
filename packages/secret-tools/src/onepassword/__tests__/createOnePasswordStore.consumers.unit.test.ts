import { SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';
import { describe, expect, it } from 'vitest';

import { type ConsumerValue, fingerprintValue, formatPushRecord } from '../secretConsumers.ts';
import type { FakeItem, FakeOp } from '../test-utils/createFakeOp.ts';
import {
  createStore,
  DUPLICATE_MESSAGE,
  duplicated,
  FIXTURE_USERNAME,
  present,
  presentWithMetadata,
  QUERY,
  readFixtureFields,
  SECRET,
  TITLE,
} from '../test-utils/storeFixtures.ts';

const GITHUB = 'github:owner/repo/TOKEN';
const VERCEL = 'vercel:team/project/TOKEN';
const USERNAME_CONSUMER = 'vercel:team/project/TOKEN_ID#username';
const RECORD = '2026-12-23T12:00:00Z sha256:0123456789abcdef';
const CONSUMERS_SECTION = { id: 'consumers', label: 'Consumers' };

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

  describe('pushToConsumers', () => {
    it('passes the consumers in order with the value, then records each pushed consumer for list', () => {
      const consumers = [{ address: GITHUB }, { address: VERCEL }, { address: 'vercel:team/other/TOKEN' }];
      const { op, store } = createStore({ items: [present(TITLE, SECRET, consumers)] });
      const received: Array<readonly ConsumerValue[]> = [];

      const result = store.pushToConsumers(QUERY, (pushed) => {
        received.push(pushed);
        return [
          { address: GITHUB, pushedAt: '2026-12-23T15:00:00Z', status: 'pushed' },
          { address: VERCEL, detail: 'HTTP 403', status: 'failed' },
          { address: 'vercel:team/other/TOKEN', pushedAt: '2026-12-23T15:00:01Z', status: 'pushed' },
        ];
      });

      expect(received).toStrictEqual([
        [
          { address: GITHUB, value: SECRET },
          { address: VERCEL, value: SECRET },
          { address: 'vercel:team/other/TOKEN', value: SECRET },
        ],
      ]);
      expect(result).toMatchObject({ recordFailure: undefined });
      expect(store.listSecrets()[0]?.consumers).toStrictEqual([
        { address: GITHUB, behind: false, pushedAt: '2026-12-23T15:00:00Z' },
        { address: VERCEL, behind: true, pushedAt: null },
        { address: 'vercel:team/other/TOKEN', behind: false, pushedAt: '2026-12-23T15:00:01Z' },
      ]);
      expect(op.items[0]).toMatchObject({ tags: ['probe-tag'] });
    });

    it("passes a #username consumer the item's username and compares its record with that field", () => {
      const consumers = [{ address: USERNAME_CONSUMER }, { address: VERCEL }];
      const { store } = createStore({ items: [present(TITLE, SECRET, consumers)] });
      const received: Array<readonly ConsumerValue[]> = [];

      store.pushToConsumers(QUERY, (pushed) => {
        received.push(pushed);
        return pushed.map(({ address }) => ({ address, pushedAt: '2026-12-23T15:00:00Z', status: 'pushed' }));
      });

      expect(received).toStrictEqual([
        [
          { address: USERNAME_CONSUMER, value: FIXTURE_USERNAME },
          { address: VERCEL, value: SECRET },
        ],
      ]);
      expect(store.listSecrets()[0]?.consumers.map(({ behind }) => behind)).toStrictEqual([false, false]);

      store.setSecret(QUERY, SECRET, { username: 'AKIANEW' });

      expect(store.listSecrets()[0]?.consumers.map(({ behind }) => behind)).toStrictEqual([true, false]);
    });

    it('passes a #username consumer of an item without a username an undefined value and lists it as behind', () => {
      const item = present(TITLE, SECRET, [{ address: USERNAME_CONSUMER, record: RECORD }]);
      const fields = readFixtureFields(item).map((field) =>
        field['id'] === 'username' ? { ...field, value: '' } : field,
      );
      const { store } = createStore({ items: [{ ...item, fields }] });
      const received: Array<readonly ConsumerValue[]> = [];

      store.pushToConsumers(QUERY, (pushed) => {
        received.push(pushed);
        return [];
      });

      expect(received).toStrictEqual([[{ address: USERNAME_CONSUMER, value: undefined }]]);
      expect(store.listSecrets()[0]?.consumers).toStrictEqual([
        { address: USERNAME_CONSUMER, behind: true, pushedAt: '2026-12-23T12:00:00Z' },
      ]);
    });

    it('reads the item again before the edit, keeping a change made during the push', () => {
      const { op, store } = createStore({ items: [present(TITLE, SECRET, [{ address: GITHUB }])] });

      store.pushToConsumers(QUERY, () => {
        const item = op.items[0];
        if (item !== undefined) item['tags'] = ['added-meanwhile'];
        return [{ address: GITHUB, pushedAt: '2026-12-23T15:00:00Z', status: 'pushed' }];
      });

      expect(op.items[0]).toMatchObject({ tags: ['added-meanwhile'] });
      expect(op.calls.map(({ args }) => args[1])).toStrictEqual(['list', 'get', 'get', 'edit']);
      expect(JSON.stringify(op.calls.map(({ args }) => args))).not.toContain(SECRET);
    });

    it('edits nothing when nothing was pushed', () => {
      const before = present(TITLE, SECRET, [{ address: GITHUB }]);
      const { op, store } = createStore({ items: [before] });

      expect(store.pushToConsumers(QUERY, () => [{ address: GITHUB, status: 'would-push' }])).toStrictEqual({
        outcomes: [{ address: GITHUB, status: 'would-push' }],
        recordFailure: undefined,
      });
      expect(op.calls.map(({ args }) => args[1])).toStrictEqual(['list', 'get']);
      expect(op.items).toStrictEqual([before]);
    });

    it('returns the outcomes with the reason when the edit that records them fails', () => {
      const { store } = createStore({
        failures: { 'item edit': { status: 1, stderr: '[ERROR] 2026/12/23 05:00:56 Too many requests.\n' } },
        items: [present(TITLE, SECRET, [{ address: GITHUB }])],
      });
      const outcomes = [{ address: GITHUB, pushedAt: '2026-12-23T15:00:00Z', status: 'pushed' } as const];

      const result = store.pushToConsumers(QUERY, () => outcomes);

      expect(result).toMatchObject({ outcomes });
      expect(result).not.toBe('missing');
      expect(typeof result === 'object' ? result.recordFailure : undefined).toMatch(/^1Password: /);
    });

    it('returns missing without calling push when the secret is not stored', () => {
      const { op, store } = createStore({ items: [present('other')] });
      let called = false;

      expect(
        store.pushToConsumers(QUERY, () => {
          called = true;
          return [];
        }),
      ).toBe('missing');
      expect(called).toBe(false);
      expect(op.calls).toHaveLength(1);
    });

    it('refuses an item without a credential before calling push', () => {
      const { store } = createStore({ items: [present(TITLE, '', [{ address: GITHUB }])] });

      expect(() => store.pushToConsumers(QUERY, () => [])).toThrow(SecretStoreError);
    });
  });

  describe('readSecret', () => {
    it('reports a consumer last pushed the current value as current, and any other as behind', () => {
      const current = `2026-12-23T12:00:00Z sha256:${fingerprintValue(SECRET)}`;
      const { store } = createStore({
        items: [
          present(TITLE, SECRET, [
            { address: GITHUB, record: current },
            { address: VERCEL, record: RECORD },
          ]),
        ],
      });

      expect(store.readSecret(QUERY)).toMatchObject({
        consumers: [
          { address: GITHUB, behind: false, pushedAt: '2026-12-23T12:00:00Z' },
          { address: VERCEL, behind: true, pushedAt: '2026-12-23T12:00:00Z' },
        ],
      });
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

/** Replaces the credential of the vault's first item in place, as an edit in the 1Password app would. */
function editCredentialInPlace(op: FakeOp, value: string): void {
  const item = op.items[0];
  if (item === undefined) throw new Error('The vault does not hold an item.');

  item['fields'] = readFixtureFields(item).map((field) => (field['id'] === 'credential' ? { ...field, value } : field));
}

// endregion | Helpers
