import fs from 'node:fs';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { checkStores } from '../checkStores.ts';
import { initStore, type InitStoreOptions } from '../initStore.ts';

describe(initStore, () => {
  it('writes a manifest with the defaults that memex store check passes', async () => {
    using tree = createTempTree({});
    fs.mkdirSync(tree.resolve('family-records'));

    const result = init(tree, { path: 'family-records', title: 'Family records', scope: 'What the family keeps.' });

    expect(result).toMatchObject({ kind: 'created', path: 'family-records/store.yaml' });
    expect(parse(fs.readFileSync(tree.resolve('family-records/store.yaml'), 'utf8'))).toStrictEqual({
      'spec-version': 1,
      id: 'family-records',
      title: 'Family records',
      scope: 'What the family keeps.',
      visibility: 'private',
      'record-types': { entity: {}, event: {}, document: {}, assertion: {}, task: {} },
    });
    const checked = await checkStores({ paths: ['family-records'], cwd: tree.dir, staged: false, tree: undefined });
    expect(checked).toMatchObject({ kind: 'checked', errors: 0, warnings: 0 });
  });

  it('writes the values that the flags give, with the record types in their order and without duplicates', () => {
    using tree = createTempTree({});

    init(tree, { id: 'notes', visibility: 'public', types: 'assertion, document,assertion' });

    const text = fs.readFileSync(tree.resolve('store.yaml'), 'utf8');
    expect(parse(text)).toMatchObject({ id: 'notes', visibility: 'public' });
    expect(text).toMatch(/\nrecord-types:\n {2}assertion: \{\}\n {2}document: \{\}\n$/);
  });

  it('refuses a directory that already contains store.yaml, without changing it', () => {
    using tree = createTempTree({ 'store.yaml': 'id: existing\n' });

    expect(() => init(tree, {})).toThrow(
      new UsageError('store.yaml already exists; memex store init does not change a store'),
    );
    expect(fs.readFileSync(tree.resolve('store.yaml'), 'utf8')).toBe('id: existing\n');
  });

  it.each([
    ['an unknown visibility', { id: 'notes', visibility: 'secret' }, '/visibility'],
    ['a malformed id', { id: 'Not An Id' }, '/id'],
    ['a store-local type without a schema', { id: 'notes', types: 'observation' }, '/record-types/observation'],
  ])('refuses %s and writes nothing', (_label, overrides, pointer) => {
    using tree = createTempTree({});

    const result = init(tree, overrides);

    expect(result.kind).toBe('refused');
    expect(result.kind === 'refused' && result.findings.map((finding) => finding.message)).toContainEqual(
      expect.stringContaining(pointer),
    );
    expect(fs.existsSync(tree.resolve('store.yaml'))).toBe(false);
  });

  it.each([
    ['--title', { title: undefined }],
    ['--scope', { scope: undefined }],
  ])('requires %s', (flag, overrides) => {
    using tree = createTempTree({});

    expect(() => init(tree, overrides)).toThrow(flag);
    expect(fs.existsSync(tree.resolve('store.yaml'))).toBe(false);
  });

  it('names --id when the directory name is not a valid id', () => {
    using tree = createTempTree({});
    fs.mkdirSync(tree.resolve('My Notes'));

    expect(() => init(tree, { path: 'My Notes' })).toThrow(
      new UsageError("the directory's name, My Notes, is not a valid store id; pass --id"),
    );
    expect(fs.existsSync(tree.resolve('My Notes/store.yaml'))).toBe(false);
  });

  it('refuses a directory that does not exist, without creating it', () => {
    using tree = createTempTree({});

    expect(() => init(tree, { path: 'missing' })).toThrow('missing: no such directory');
    expect(fs.existsSync(tree.resolve('missing'))).toBe(false);
  });

  it('refuses a path that is a file', () => {
    using tree = createTempTree({ 'notes.md': '' });

    expect(() => init(tree, { path: 'notes.md' })).toThrow('notes.md is not a directory');
  });
});

// region | Helpers

/** Runs `initStore` in the tree with a title and a scope, which the given options replace or extend. */
function init(tree: TempTree, overrides: Partial<InitStoreOptions>) {
  return initStore({
    cwd: tree.dir,
    path: undefined,
    id: undefined,
    title: 'A store',
    scope: 'Records for a test.',
    visibility: undefined,
    types: undefined,
    ...overrides,
  });
}

// endregion | Helpers
