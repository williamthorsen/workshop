import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import type { FileSource } from '../../sources/file-source.ts';
import { readDirectory } from '../../sources/readDirectory.ts';
import { openStores } from '../../store/openStores.ts';
import type { StoreSet } from '../../store/StoreSet.ts';
import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import { createRecord } from '../createRecord.ts';
import { resolveBareSlugs } from '../resolveBareSlugs.ts';
import { createDirectoryContext } from '../write-context.ts';
import { writeNewRecord } from '../writeNewRecord.ts';

const MANIFEST = renderManifest({
  'record-types': {
    entity: { kinds: { person: { directory: 'people' }, account: { directory: 'accounts' } } },
    event: {},
    assertion: { directory: 'assertions' },
    document: { kinds: { source: { verbatim: true } } },
    observation: { schema: 'schemas/observation.json', 'has-slug': false },
    task: { verbatim: true },
  },
});
const OBSERVATION_SCHEMA = JSON.stringify({ required: ['summary'], properties: { summary: { type: 'string' } } });

describe('create', () => {
  it('mints the id and created-at, derives the slug, and writes into the kind directory', async () => {
    using tree = createStoreTree({});
    const store = await openStore(tree);

    const result = await store.create({ fields: { 'record-type': 'entity', kind: 'person', title: 'Zoë Smith' } });

    expect(result.ok).toBe(true);
    const record = result.ok ? result.record : undefined;
    expect(record?.path).toMatch(/^records\/people\/zoe-smith--[0-7][0-9A-HJKMNP-TV-Z]{25}\.md$/);
    expect(record?.fields['created-at']).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/);
    expect(tree.read(record?.path ?? '')).toContain('title: Zoë Smith');
  });

  it('keeps a supplied id and created-at, and writes the body', async () => {
    using tree = createStoreTree({});
    const store = await openStore(tree);

    const result = await store.create({
      fields: { id: IDS.a, 'record-type': 'assertion', title: 'Imported', 'created-at': '2019-04-01' },
      body: 'Imported text.',
      directory: 'imported',
    });

    expect(result).toMatchObject({ ok: true, record: { id: IDS.a, path: `records/imported/imported--${IDS.a}.md` } });
    expect(tree.read(`records/imported/imported--${IDS.a}.md`)).toBe(
      `---\nid: ${IDS.a}\nrecord-type: assertion\ntitle: Imported\ncreated-at: 2019-04-01\n---\n\nImported text.\n`,
    );
  });

  it('writes a record of a type without slugs as <ulid>.md', async () => {
    using tree = createStoreTree({ 'schemas/observation.json': OBSERVATION_SCHEMA });
    const store = await openStore(tree);

    const result = await store.create({
      fields: { id: IDS.a, 'record-type': 'observation', title: 'Saw it', summary: 'x' },
    });

    expect(result).toMatchObject({ ok: true, record: { path: `records/observation/${IDS.a}.md` } });
  });

  it('resolves a bare slug to the match in the nearest folder', async () => {
    using tree = createStoreTree({
      [`records/accounts/a/jane--${IDS.a}.md`]: person(IDS.a, 'Jane'),
      [`records/accounts/b/jane--${IDS.b}.md`]: person(IDS.b, 'Jane'),
    });
    const store = await openStore(tree);

    const result = await store.create({
      fields: {
        'record-type': 'event',
        kind: 'call',
        title: 'Call',
        date: '2026-01-02',
        participants: [{ entity: 'jane' }],
      },
      directory: 'accounts/b/events',
    });

    expect(result.ok && result.record.fields['participants']).toStrictEqual([{ entity: `jane--${IDS.b}` }]);
  });

  it('reports a bare slug that matches several records in the nearest folder, and writes nothing', async () => {
    using tree = createStoreTree({
      [`records/accounts/a/jane--${IDS.a}.md`]: person(IDS.a, 'Jane'),
      [`records/accounts/b/jane--${IDS.b}.md`]: person(IDS.b, 'Jane'),
    });
    const store = await openStore(tree);

    const result = await store.create({
      fields: {
        'record-type': 'event',
        kind: 'call',
        title: 'Call',
        date: '2026-01-02',
        participants: [{ entity: 'jane' }],
      },
    });

    expect(result).toMatchObject({ ok: false, findings: [{ code: 'unresolved-slug', field: 'participants' }] });
    expect(tree.list('records')).toStrictEqual(['accounts']);
  });

  it('returns the schema findings of an invalid record, each with its field, and writes nothing', async () => {
    using tree = createStoreTree({});
    const store = await openStore(tree);

    const result = await store.create({
      fields: { 'record-type': 'event', kind: 'call', title: 'Call', date: 'today' },
    });

    expect(result).toMatchObject({ ok: false, findings: [{ code: 'schema', field: 'date' }] });
    expect(tree.exists('records')).toBe(false);
  });

  it('rejects a title from which no slug can be made', async () => {
    using tree = createStoreTree({});
    const store = await openStore(tree);

    const result = await store.create({ fields: { 'record-type': 'assertion', title: '日本語' } });

    expect(result).toMatchObject({ ok: false, findings: [{ code: 'schema', field: 'title' }] });
  });

  it('rejects an id that a record of the store already has', async () => {
    using tree = createStoreTree({ [`records/assertions/a--${IDS.a}.md`]: renderRecord({ id: IDS.a }) });
    const store = await openStore(tree);

    const result = await store.create({ fields: { id: IDS.a, 'record-type': 'assertion', title: 'Again' } });

    expect(result).toMatchObject({ ok: false, findings: [{ code: 'duplicate-id' }] });
  });

  it('throws for a store opened from a FileSource', async () => {
    using tree = createStoreTree({});
    const stores = await openStores([wrapSource(readDirectory(tree.dir))]);

    await expect(stores.stores[0]?.create({ fields: { 'record-type': 'assertion', title: 'X' } })).rejects.toThrow(
      /read-only/,
    );
  });
});

describe('update', () => {
  const original = [
    '---',
    `id: ${IDS.a}`,
    'record-type: assertion',
    '# Kept as written.',
    'title: Original',
    'created-at: 2026-01-01',
    'applies-to: [bc, ab]',
    'tags:',
    '  - old',
    '---',
    '',
    'Body text.',
    '',
  ].join('\n');

  it('changes only the named fields, keeping the order and comments of the others', async () => {
    using tree = createStoreTree({ [`records/a--${IDS.a}.md`]: original });
    const store = await openStore(tree);

    const result = await store.update(IDS.a, {
      fields: { title: 'Revised', tags: undefined, 'verified-at': '2026-02-01' },
    });

    expect(result.ok).toBe(true);
    expect(tree.read(`records/a--${IDS.a}.md`)).toBe(
      [
        '---',
        `id: ${IDS.a}`,
        'record-type: assertion',
        '# Kept as written.',
        'title: Revised',
        'created-at: 2026-01-01',
        'applies-to: [ bc, ab ]',
        'verified-at: 2026-02-01',
        '---',
        '',
        'Body text.',
        '',
      ].join('\n'),
    );
  });

  it('replaces the body when the changes name one', async () => {
    using tree = createStoreTree({ [`records/a--${IDS.a}.md`]: original });
    const store = await openStore(tree);

    await store.update(IDS.a, { body: 'New body.' });

    expect(tree.read(`records/a--${IDS.a}.md`)).toMatch(/---\n\nNew body\.\n$/);
  });

  it.each([
    ['a field change', { fields: { title: 'Revised' } }, 'Some text'],
    ['a body change', { body: 'Other text' }, 'Other text'],
  ])('keeps a verbatim body without a trailing newline through %s', async (_case, changes, body) => {
    const verbatim = [
      '---',
      `id: ${IDS.a}`,
      'record-type: document',
      'kind: source',
      'title: An email',
      'created-at: 2026-01-01',
      '---',
      '',
      'Some text',
    ].join('\n');
    using tree = createStoreTree({ [`records/a--${IDS.a}.md`]: verbatim });
    const store = await openStore(tree);

    const result = await store.update(IDS.a, changes);

    expect(result.ok).toBe(true);
    expect(tree.read(`records/a--${IDS.a}.md`)).toMatch(new RegExp(String.raw`---\n\n${body}$`));
    expect((await openStore(tree)).get(IDS.a)?.body).toBe(body);
  });

  it('reports a conflict when the file changed after the given version was read', async () => {
    using tree = createStoreTree({ [`records/a--${IDS.a}.md`]: original });
    const store = await openStore(tree);
    const { version } = store.get(IDS.a) ?? {};
    tree.write(`records/a--${IDS.a}.md`, original.replace('Original', 'Edited elsewhere'));

    const result = await store.update(IDS.a, { fields: { title: 'Mine' } }, { ifVersion: version ?? '' });

    expect(result).toMatchObject({ ok: false, findings: [{ code: 'conflict' }] });
    expect(tree.read(`records/a--${IDS.a}.md`)).toContain('Edited elsewhere');
  });

  it('refuses a kind that the record type does not declare, and writes nothing', async () => {
    const original = person(IDS.a, 'Jane');
    using tree = createStoreTree({ [`records/people/jane--${IDS.a}.md`]: original });
    const store = await openStore(tree);

    const result = await store.update(IDS.a, { fields: { kind: 'robot' } });

    expect(result).toMatchObject({ ok: false, findings: [{ code: 'unknown-kind', field: 'kind' }] });
    expect(tree.read(`records/people/jane--${IDS.a}.md`)).toBe(original);
  });

  it('reports an update of a record whose type the store does not declare, rather than throwing', async () => {
    using tree = createStoreTree({ [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a, 'record-type': 'widget' }) });
    const store = await openStore(tree);

    const result = await store.update(IDS.a, { fields: { title: 'Renamed' } });

    expect(result).toMatchObject({ ok: false, findings: [{ code: 'unknown-record-type', field: 'record-type' }] });
  });

  it('refuses to change the id or the record type, and an invalid value', async () => {
    using tree = createStoreTree({ [`records/a--${IDS.a}.md`]: original });
    const store = await openStore(tree);

    await expect(store.update(IDS.a, { fields: { id: IDS.b } })).resolves.toMatchObject({
      ok: false,
      findings: [{ code: 'schema', field: 'id' }],
    });
    await expect(store.update(IDS.a, { fields: { 'verified-at': 'later' } })).resolves.toMatchObject({
      ok: false,
      findings: [{ code: 'schema', field: 'verified-at' }],
    });
  });
});

describe('supersede', () => {
  it('creates a record that supersedes the given one, leaving the old record unchanged', async () => {
    const old = renderRecord({ id: IDS.a, title: 'Old rule' });
    using tree = createStoreTree({ [`records/assertions/old-rule--${IDS.a}.md`]: old });
    const store = await openStore(tree);

    const result = await store.supersede(IDS.a, { fields: { 'record-type': 'assertion', title: 'New rule' } });

    expect(result.ok && result.record.fields['supersedes']).toBe(`old-rule--${IDS.a}`);
    expect(tree.read(`records/assertions/old-rule--${IDS.a}.md`)).toBe(old);
  });
});

describe(createRecord, () => {
  it('reads only the header and the records that the new record names', async () => {
    using tree = createStoreTree({
      [`records/people/jane--${IDS.a}.md`]: person(IDS.a, 'Jane'),
      [`records/people/omar--${IDS.b}.md`]: person(IDS.b, 'Omar'),
      [`records/assertions/c--${IDS.c}.md`]: renderRecord({ id: IDS.c }),
    });
    const reads: string[] = [];
    const source = wrapSource(readDirectory(tree.dir), reads);

    const result = await writeNewRecord(await createDirectoryContext(source), {
      fields: {
        'record-type': 'event',
        kind: 'call',
        title: 'Call',
        date: '2026-01-02',
        participants: [{ entity: 'jane' }],
      },
    });

    expect(result.ok).toBe(true);
    expect(reads).toStrictEqual(['store.yaml', 'schemas/observation.json', `records/people/jane--${IDS.a}.md`]);
  });

  it('writes a record of a verbatim kind whose body contains text in double brackets', async () => {
    using tree = createStoreTree({});

    const result = await createRecord(tree.dir, {
      fields: { 'record-type': 'document', kind: 'source', title: 'An email' },
      body: 'Run [[Some title]] and [[gone--01JH0000000000000000000009]].',
    });

    expect(result).toMatchObject({ ok: true, warnings: [] });
  });

  it.each([
    ['kind', { 'record-type': 'document', kind: 'source', title: 'An email' }],
    ['type', { 'record-type': 'task', kind: 'filing', title: 'File it', 'due-at': '2027-01-31', status: 'open' }],
  ])('writes the body of a record of a verbatim %s unchanged', async (_case, fields) => {
    using tree = createStoreTree({});

    const result = await createRecord(tree.dir, { fields, body: 'Hello,\n\nRegards' });

    expect(result).toMatchObject({ ok: true });
    const record = result.ok ? result.record : undefined;
    expect(tree.read(record?.path ?? '')).toMatch(/---\n\nHello,\n\nRegards$/);
    expect((await openStore(tree)).get(record?.id ?? '')?.body).toBe('Hello,\n\nRegards');
  });

  it('writes a record whose reference is outside the store, with a warning', async () => {
    using tree = createStoreTree({});

    const result = await createRecord(tree.dir, {
      fields: { 'record-type': 'assertion', title: 'Cites another store', supersedes: `elsewhere--${IDS.c}` },
    });

    expect(result).toMatchObject({ ok: true, warnings: [{ code: 'unresolved-reference', severity: 'warning' }] });
  });
});

describe(resolveBareSlugs, () => {
  it('returns the fields with each resolvable bare slug rewritten, and reports the others', async () => {
    using tree = createStoreTree({ [`records/people/jane--${IDS.a}.md`]: person(IDS.a, 'Jane') });
    const store = await openStore(tree);
    const fields = { 'record-type': 'event', participants: [{ entity: 'jane' }, { entity: 'nobody' }] };

    const result = await resolveBareSlugs(store, 'records/event/call.md', fields);

    expect(result.fields['participants']).toStrictEqual([{ entity: `jane--${IDS.a}` }, { entity: 'nobody' }]);
    expect(result.findings).toMatchObject([{ code: 'unresolved-slug', field: 'participants' }]);
    expect(fields.participants[0]).toStrictEqual({ entity: 'jane' });
  });
});

// region | Helpers

function createStoreTree(files: Record<string, string>): TempTree {
  return createTempTree(
    { 'store.yaml': MANIFEST, 'schemas/observation.json': OBSERVATION_SCHEMA, ...files },
    { prefix: 'memex-write-' },
  );
}

async function openStore(tree: TempTree): Promise<NonNullable<StoreSet['stores'][number]>> {
  const stores = await openStores([tree.dir]);
  const store = stores.stores[0];
  if (store === undefined) throw new Error('The store did not open.');
  return store;
}

function person(id: string, title: string): string {
  return renderRecord({ id, 'record-type': 'entity', kind: 'person', title });
}

function wrapSource(source: FileSource, reads: string[] = []): FileSource {
  return {
    root: source.root,
    listFiles: async () => source.listFiles(),
    readFile: async (file) => {
      reads.push(file);
      return source.readFile(file);
    },
    readBytes: async (file) => source.readBytes(file),
  };
}

// endregion | Helpers
