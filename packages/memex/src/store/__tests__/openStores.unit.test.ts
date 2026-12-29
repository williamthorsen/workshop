import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import { openStores } from '../openStores.ts';

const RECORDS = path.join(import.meta.dirname, 'fixtures', 'records-store');
const KNOWLEDGE = path.join(import.meta.dirname, 'fixtures', 'knowledge-store');

const JANE = '01JF8Z6Q4M9W1T3Y5B7C2D0E8G';
const COMPANY = '01JF8ZA3H5K7M9P1R3T5V7X9Z1';
const FILING = '01JF8Z9K2P4R6S8T0V2X4Z6B8D';
const RECEIPT = '01JF8ZB7N9Q1S3V5W7Y9A1C3E5';
const DEADLINE = '01JG0000000000000000000001';
const OLD_DEADLINE = '01JG0000000000000000000000';

describe(openStores, () => {
  it('opens each store with its manifest and its records, skipping sidecars', async () => {
    const stores = await openStores([RECORDS, KNOWLEDGE]);

    expect(stores.stores.map((store) => store.manifest.id)).toStrictEqual(['example-records', 'example-knowledge']);
    expect(stores.list().map((record) => record.id)).toHaveLength(6);
    expect(stores.list().some((record) => record.path.endsWith('todo.md'))).toBe(false);
  });

  it('gets a record by id in any of the opened stores', async () => {
    const stores = await openStores([RECORDS, KNOWLEDGE]);

    expect(stores.get(DEADLINE)).toMatchObject({ storeId: 'example-knowledge', fields: { title: 'Filing deadline' } });
    expect(stores.get(FILING)).toMatchObject({
      storeId: 'example-records',
      path: `records/accounts/example-co/events/annual-filing--${FILING}.md`,
    });
    expect(stores.get(FILING)?.body).toContain('Filed online');
    expect(stores.get('01JF8Z0000000000000000000Z')).toBeUndefined();
  });

  it('lists records by record type, kind, and tags', async () => {
    const stores = await openStores([RECORDS]);

    expect(stores.list({ recordType: 'entity' }).map((record) => record.id)).toStrictEqual([COMPANY, JANE]);
    expect(stores.list({ recordType: 'entity', kind: 'person' }).map((record) => record.id)).toStrictEqual([JANE]);
    expect(stores.list({ tags: ['missing'] })).toStrictEqual([]);
    expect(stores.stores[0]?.list({ recordType: 'document' }).map((record) => record.id)).toStrictEqual([RECEIPT]);
  });

  it('returns the frontmatter references and the body links of a record', async () => {
    const stores = await openStores([RECORDS, KNOWLEDGE]);

    expect(stores.links(FILING)).toStrictEqual([
      { field: 'sources', targetId: RECEIPT },
      { field: 'participants', targetId: COMPANY },
      { field: 'participants', targetId: JANE },
      { targetId: DEADLINE, label: 'the filing rule' },
    ]);
  });

  it('derives inverse relations through referrers, across stores', async () => {
    const stores = await openStores([RECORDS, KNOWLEDGE]);

    expect(stores.referrers(OLD_DEADLINE).map((record) => record.id)).toStrictEqual([DEADLINE]);
    expect(stores.referrers(COMPANY).map((record) => record.id)).toStrictEqual([FILING, JANE]);
    expect(stores.referrers(DEADLINE).map((record) => record.id)).toStrictEqual([FILING]);
  });

  it('does not return a body link of a verbatim kind from links or referrers', async () => {
    using tree = createTempTree(
      {
        'store.yaml': renderManifest({
          'record-types': { assertion: {}, document: { kinds: { source: { verbatim: true } } } },
        }),
        [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a }),
        [`records/b--${IDS.b}.md`]: renderRecord({ id: IDS.b }),
        [`records/c--${IDS.c}.md`]: renderRecord(
          { id: IDS.c, 'record-type': 'document', kind: 'source', supersedes: `a--${IDS.a}` },
          `Quoted: [[b--${IDS.b}]].`,
        ),
      },
      { prefix: 'memex-verbatim-' },
    );
    const stores = await openStores([tree.dir]);

    expect(stores.links(IDS.c)).toStrictEqual([{ field: 'supersedes', targetId: IDS.a }]);
    expect(stores.referrers(IDS.a).map((record) => record.id)).toStrictEqual([IDS.c]);
    expect(stores.referrers(IDS.b)).toStrictEqual([]);
  });

  it('finds entities by identifier and records by external ref', async () => {
    const stores = await openStores([RECORDS]);

    expect(stores.findByIdentifier('email-domain', 'example.com').map((record) => record.id)).toStrictEqual([COMPANY]);
    expect(stores.findByIdentifier('email-domain', 'example.org')).toStrictEqual([]);
    expect(stores.findByExternalRef('registry', 'AR-2026-004417').map((record) => record.id)).toStrictEqual([FILING]);
  });

  it('finds entities by contact kind and value', async () => {
    using tree = createTempTree(
      {
        'store.yaml': renderManifest(),
        [`records/a--${IDS.a}.md`]: renderRecord({
          id: IDS.a,
          'record-type': 'entity',
          kind: 'person',
          contacts: [{ kind: 'email', value: 'jane@example.com' }],
        }),
        [`records/b--${IDS.b}.md`]: renderRecord({
          id: IDS.b,
          'record-type': 'entity',
          kind: 'person',
          contacts: [{ kind: 'phone', value: 'jane@example.com' }],
        }),
        // An assertion is not an entity, so its contacts field is not a contact.
        [`records/c--${IDS.c}.md`]: renderRecord({
          id: IDS.c,
          contacts: [{ kind: 'email', value: 'jane@example.com' }],
        }),
      },
      { prefix: 'memex-contacts-' },
    );
    const stores = await openStores([tree.dir]);

    expect(stores.findByContact('email', 'jane@example.com').map((record) => record.id)).toStrictEqual([IDS.a]);
    expect(stores.findByContact('email', 'Jane@example.com')).toStrictEqual([]);
    expect(stores.findByContact('website', 'jane@example.com')).toStrictEqual([]);
  });

  it('narrows an external-ref lookup by kind when one is given', async () => {
    using tree = createTempTree(
      {
        'store.yaml': renderManifest(),
        [`records/a--${IDS.a}.md`]: renderRecord({
          id: IDS.a,
          'external-refs': [{ system: 'gmail', kind: 'thread', ref: '18c2f' }],
        }),
        [`records/b--${IDS.b}.md`]: renderRecord({
          id: IDS.b,
          'external-refs': [{ system: 'gmail', kind: 'message', ref: '18c2f' }],
        }),
        [`records/c--${IDS.c}.md`]: renderRecord({ id: IDS.c, 'external-refs': [{ system: 'gmail', ref: '18c2f' }] }),
      },
      { prefix: 'memex-external-refs-' },
    );
    const stores = await openStores([tree.dir]);

    expect(stores.findByExternalRef('gmail', '18c2f', 'thread').map((record) => record.id)).toStrictEqual([IDS.a]);
    expect(stores.findByExternalRef('gmail', '18c2f', 'draft')).toStrictEqual([]);
    expect(stores.findByExternalRef('gmail', '18c2f').map((record) => record.id)).toStrictEqual([IDS.a, IDS.b, IDS.c]);
  });

  it('returns records and links that survive a JSON round trip', async () => {
    const stores = await openStores([RECORDS, KNOWLEDGE]);
    const data = { records: stores.list(), links: stores.links(FILING) };

    // eslint-disable-next-line unicorn/prefer-structured-clone -- the round trip through JSON is the subject.
    expect(JSON.parse(JSON.stringify(data))).toStrictEqual(data);
  });

  it('composes the schema of a type and kind from the common and core schemas', async () => {
    const stores = await openStores([RECORDS]);

    const references = readAllOfReferences(stores.stores[0]?.schemaFor('event'));

    expect(references.map((reference) => reference.split('/').at(-1))).toStrictEqual([
      'common.schema.json',
      'event.schema.json',
    ]);
    expect(() => stores.stores[0]?.schemaFor('observation')).toThrow(/does not declare/);
  });

  it('refreshes into a new snapshot that sees a change, leaving the old one unchanged', async () => {
    using tree = createTempTree(
      { 'store.yaml': manifest('refresh-store'), [`records/${JANE}.md`]: recordFile(JANE, 'Jane') },
      { prefix: 'memex-refresh-' },
    );
    const before = await openStores([tree.dir]);
    tree.write(`records/${COMPANY}.md`, recordFile(COMPANY, 'Company'));

    const after = await before.refresh();

    expect(before.list()).toHaveLength(1);
    expect(after.list()).toHaveLength(2);
  });

  it('throws when two stores declare the same id', async () => {
    using first = createTempTree({ 'store.yaml': manifest('same') }, { prefix: 'memex-dup-' });
    using second = createTempTree({ 'store.yaml': manifest('same') }, { prefix: 'memex-dup-' });

    await expect(openStores([first.dir, second.dir])).rejects.toThrow(/both declare the id same/);
  });

  it('throws when a source does not contain store.yaml', async () => {
    using tree = createTempTree({ 'README.md': 'not a store' }, { prefix: 'memex-none-' });

    await expect(openStores([tree.dir])).rejects.toThrow(/store\.yaml is missing/);
  });
});

// region | Helpers

function manifest(id: string): string {
  return `spec-version: 1\nid: ${id}\ntitle: T\nscope: S\nvisibility: private\nrecord-types:\n  assertion: {}\n`;
}

function readAllOfReferences(schema: Record<string, unknown> | undefined): string[] {
  const parts = Array.isArray(schema?.['allOf']) ? schema['allOf'] : [];
  return parts.map((part: unknown) =>
    typeof part === 'object' && part !== null && '$ref' in part && typeof part.$ref === 'string' ? part.$ref : '',
  );
}

function recordFile(id: string, title: string): string {
  return `---\nid: ${id}\nrecord-type: assertion\ntitle: ${title}\ncreated-at: 2026-01-01\n---\n`;
}

// endregion | Helpers
