import fs from 'node:fs';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { parseRecordFile } from '../../records/parseRecordFile.ts';
import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import { checkStores } from '../checkStores.ts';
import { newRecord, type NewRecordOptions, type NewRecordResult } from '../newRecord.ts';

describe(newRecord, () => {
  it('creates a record that check passes, and returns its path relative to the working directory', async () => {
    using tree = createTempTree({ 'store/store.yaml': renderManifest() });

    const result = await create(tree, { recordType: 'assertion', title: 'Water boils at 100 °C' }, 'store');

    const created = expectCreated(result);
    expect(created).toMatchObject({ store: '.', warnings: [] });
    expect(created.path).toBe(`records/assertion/water-boils-at-100-c--${created.id}.md`);
    expect(readFields(tree, `store/${created.path}`)).toMatchObject({ 'record-type': 'assertion', id: created.id });
    await expect(
      checkStores({ paths: ['store'], cwd: tree.dir, staged: false, tree: undefined }),
    ).resolves.toMatchObject({ kind: 'checked', errors: 0, warnings: 0 });
  });

  it('finds the store above the working directory and names its root relative to it', async () => {
    using tree = createTempTree({ 'store/store.yaml': renderManifest(), 'store/records/.keep': '' });

    const result = await create(tree, { recordType: 'assertion', title: 'Deep' }, 'store/records');

    expect(expectCreated(result)).toMatchObject({ store: '..', path: expect.stringMatching(/^assertion\/deep--/) });
  });

  it('reads the fields and the body from a file, keeping a supplied id and created-at', async () => {
    using tree = createTempTree({
      'store.yaml': renderManifest(),
      'input.md': renderRecord({ id: IDS.a, 'created-at': '2025-05-05', title: 'From a file' }, 'The body.'),
    });

    const result = await create(tree, { recordType: 'assertion', from: { kind: 'file', path: 'input.md' } });

    expect(result).toMatchObject({ kind: 'created', id: IDS.a, path: `records/assertion/from-a-file--${IDS.a}.md` });
    const parsed = parseRecordFile(fs.readFileSync(tree.resolve(`records/assertion/from-a-file--${IDS.a}.md`), 'utf8'));
    expect(parsed).toMatchObject({ ok: true, body: 'The body.\n', fields: { 'created-at': '2025-05-05' } });
  });

  it('reads stdin, and lets the flags override the title and the kind', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });
    const text = '---\ntitle: Old title\nkind: organization\n---\n';

    const result = await create(tree, {
      recordType: 'entity',
      from: { kind: 'stdin', text },
      title: 'Jane Doe',
      kind: 'person',
    });

    expect(readFields(tree, expectCreated(result).path)).toMatchObject({ title: 'Jane Doe', kind: 'person' });
  });

  it('places the record in the folder and under the slug that the flags name', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const result = await create(tree, { recordType: 'assertion', title: 'Placed', dir: 'facts/physics', slug: 'boil' });

    const created = expectCreated(result);
    expect(created.path).toBe(`records/facts/physics/boil--${created.id}.md`);
  });

  it('refuses a record type that the store does not declare, without writing a file', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const result = await create(tree, { recordType: 'widget', title: 'A widget' });

    expect(result).toMatchObject({
      kind: 'refused',
      store: '.',
      findings: [{ code: 'unknown-record-type', severity: 'error', store: '.' }],
    });
    expect(fs.existsSync(tree.resolve('records'))).toBe(false);
  });

  it('refuses a record that fails validation, without writing a file', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const result = await create(tree, { recordType: 'entity', title: 'Nobody' });

    expect(result).toMatchObject({
      kind: 'refused',
      findings: expect.arrayContaining([expect.objectContaining({ field: 'kind' })]),
    });
    expect(fs.existsSync(tree.resolve('records'))).toBe(false);
  });

  it.each([
    ['a missing file', { kind: 'file', path: 'absent.md' }, /^--from absent\.md: no such file$/],
    ['a directory', { kind: 'file', path: 'records' }, /^--from records is a directory/],
    ['an empty stdin', { kind: 'stdin', text: '' }, /^--from stdin: The file does not open with frontmatter\.$/],
    [
      'another record type',
      { kind: 'stdin', text: '---\nrecord-type: event\n---\n' },
      /^--from stdin states record-type event, but the operand is assertion$/,
    ],
  ] as const)('rejects %s as a usage error', async (_label, from, message) => {
    using tree = createTempTree({ 'store.yaml': renderManifest(), 'records/.keep': '' });

    const created = create(tree, { recordType: 'assertion', from, title: 'X' });

    await expect(created).rejects.toThrow(UsageError);
    await expect(created).rejects.toThrow(message);
  });

  it('rejects a working directory outside any store as a usage error', async () => {
    using tree = createTempTree({ 'empty/file.txt': '' });

    const created = create(tree, { recordType: 'assertion', title: 'X' }, 'empty');

    await expect(created).rejects.toThrow(UsageError);
    await expect(created).rejects.toThrow(/contains store\.yaml; run memex record create inside a store$/);
  });
});

// region | Helpers

/** Runs `newRecord` from a directory of the tree, by default its root, with every unset option undefined. */
function create(
  tree: TempTree,
  options: Partial<NewRecordOptions> & Pick<NewRecordOptions, 'recordType'>,
  cwd = '.',
): ReturnType<typeof newRecord> {
  return newRecord({
    cwd: tree.resolve(cwd),
    from: undefined,
    title: undefined,
    kind: undefined,
    dir: undefined,
    slug: undefined,
    ...options,
  });
}

/** Returns the result narrowed to a created record, failing the test when the write was refused. */
function expectCreated(result: NewRecordResult): Extract<NewRecordResult, { kind: 'created' }> {
  if (result.kind !== 'created') throw new Error(`Expected a created record: ${JSON.stringify(result.findings)}`);
  return result;
}

/** Returns the frontmatter of a record file in the tree. */
function readFields(tree: TempTree, file: string): Record<string, unknown> {
  const parsed = parseRecordFile(fs.readFileSync(tree.resolve(file), 'utf8'));
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.fields;
}

// endregion | Helpers
