import path from 'node:path';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import type { Finding } from '../../model/types.ts';
import { getCoreSchemaId } from '../../schemas/coreSchemas.ts';
import { openStores } from '../../store/openStores.ts';
import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';

const FIXTURES = path.join(import.meta.dirname, '..', '..', 'store', '__tests__', 'fixtures');

describe('validate', () => {
  it('reports nothing for the valid two-store fixture', async () => {
    const stores = await openStores([path.join(FIXTURES, 'records-store'), path.join(FIXTURES, 'knowledge-store')]);

    await expect(stores.validate()).resolves.toStrictEqual([]);
  });

  it('reports a schema violation with the field that it concerns', async () => {
    const findings = await validateTree({
      [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a, 'created-at': 'soon' }),
    });

    expect(findings).toStrictEqual([
      expect.objectContaining({
        code: 'schema',
        severity: 'error',
        path: `records/a--${IDS.a}.md`,
        recordId: IDS.a,
        field: 'created-at',
      }),
    ]);
  });

  it('reports a missing required field by its name', async () => {
    const findings = await validateTree({ [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a, title: undefined }) });

    expect(summarize(findings)).toContainEqual({ code: 'schema', field: 'title' });
  });

  it('reports a reference that does not resolve and a body link that is not a reference', async () => {
    const findings = await validateTree({
      [`records/a--${IDS.a}.md`]: renderRecord(
        { id: IDS.a, supersedes: `gone--${IDS.c}` },
        `See [[Some title]] and [[gone--${IDS.c}]].`,
      ),
    });

    expect(summarize(findings)).toStrictEqual([
      { code: 'unresolved-reference', field: 'supersedes' },
      { code: 'unresolved-reference', field: undefined },
      { code: 'unresolved-reference', field: undefined },
    ]);
  });

  it('does not read the body links of a verbatim kind, and still checks its frontmatter references', async () => {
    const findings = await validateTree(
      {
        [`records/a--${IDS.a}.md`]: renderRecord(
          { id: IDS.a, 'record-type': 'document', kind: 'source', supersedes: `gone--${IDS.c}` },
          `Quoted: [[Some title]] and [[gone--${IDS.c}]].`,
        ),
      },
      { 'record-types': { document: { kinds: { source: { verbatim: true } } } } },
    );

    expect(summarize(findings)).toStrictEqual([{ code: 'unresolved-reference', field: 'supersedes' }]);
  });

  it('lets a kind that is not verbatim override a verbatim type', async () => {
    const findings = await validateTree(
      {
        [`records/a--${IDS.a}.md`]: renderRecord(
          { id: IDS.a, 'record-type': 'document', kind: 'note' },
          'See [[Some title]].',
        ),
      },
      { 'record-types': { document: { verbatim: true, kinds: { note: { verbatim: false } } } } },
    );

    expect(summarize(findings)).toStrictEqual([{ code: 'unresolved-reference', field: undefined }]);
  });

  it('reports a bare slug in a committed reference', async () => {
    const findings = await validateTree({ [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a, supersedes: 'b' }) });

    expect(summarize(findings)).toStrictEqual([{ code: 'unresolved-slug', field: 'supersedes' }]);
  });

  it('reports a reference whose target has another type', async () => {
    const findings = await validateTree({
      [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a }),
      [`records/b--${IDS.b}.md`]: renderRecord({
        id: IDS.b,
        'record-type': 'event',
        kind: 'meeting',
        date: '2026-01-01',
        participants: [{ entity: `a--${IDS.a}` }],
      }),
    });

    expect(summarize(findings)).toStrictEqual([{ code: 'reference-type-mismatch', field: 'participants' }]);
  });

  it('warns about a reference whose slug differs from the target or that omits it', async () => {
    const findings = await validateTree({
      [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a }),
      [`records/b--${IDS.b}.md`]: renderRecord({ id: IDS.b, supersedes: `old-name--${IDS.a}`, sources: [IDS.a] }),
    });

    expect(findings.map(({ code, severity, field }) => ({ code, severity, field }))).toStrictEqual([
      { code: 'stale-reference-label', severity: 'warning', field: 'supersedes' },
      { code: 'stale-reference-label', severity: 'warning', field: 'sources' },
    ]);
  });

  it('reports a reference from a widely shared store into a less widely shared one', async () => {
    using shared = createTempTree(
      {
        'store.yaml': renderManifest({ id: 'shared-store', visibility: 'public' }),
        [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a, supersedes: `b--${IDS.b}` }),
      },
      { prefix: 'memex-validate-' },
    );
    using secret = createTempTree(
      {
        'store.yaml': renderManifest({ id: 'private-store' }),
        [`records/b--${IDS.b}.md`]: renderRecord({ id: IDS.b }),
      },
      { prefix: 'memex-validate-' },
    );
    const stores = await openStores([shared.dir, secret.dir]);

    expect(summarize(await stores.validate())).toStrictEqual([
      { code: 'reference-to-less-shared-store', field: 'supersedes' },
    ]);
  });

  it('reports a document whose attachment does not exist', async () => {
    const findings = await validateTree({
      [`records/a--${IDS.a}.md`]: renderRecord({
        id: IDS.a,
        'record-type': 'document',
        kind: 'contract',
        file: 'files/missing.pdf',
      }),
    });

    expect(summarize(findings)).toStrictEqual([{ code: 'missing-file', field: 'file' }]);
  });

  it('reports a duplicate id within a store and across the opened stores', async () => {
    const findings = await validateTree({
      [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a }),
      [`records/other/a-copy--${IDS.a}.md`]: renderRecord({ id: IDS.a }),
    });
    using first = createTempTree(
      { 'store.yaml': renderManifest({ id: 'first' }), [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a }) },
      { prefix: 'memex-validate-' },
    );
    using second = createTempTree(
      { 'store.yaml': renderManifest({ id: 'second' }), [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a }) },
      { prefix: 'memex-validate-' },
    );
    const stores = await openStores([first.dir, second.dir]);

    expect(summarize(findings)).toStrictEqual([
      { code: 'duplicate-id', field: 'id' },
      { code: 'duplicate-id', field: 'id' },
    ]);
    expect(summarize(await stores.validate())).toStrictEqual([
      { code: 'duplicate-id', field: 'id' },
      { code: 'duplicate-id', field: 'id' },
    ]);
    await expect(stores.stores[0]?.validate()).resolves.toStrictEqual([]);
  });

  it('names the store of each finding, including each side of an id duplicated across stores', async () => {
    using first = createTempTree(
      {
        'store.yaml': renderManifest({ id: 'first' }),
        [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a }),
        [`records/b--${IDS.b}.md`]: renderRecord({ id: IDS.b, 'created-at': 'soon' }),
      },
      { prefix: 'memex-validate-' },
    );
    using second = createTempTree(
      { 'store.yaml': renderManifest({ id: 'second' }), [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a }) },
      { prefix: 'memex-validate-' },
    );
    const stores = await openStores([first.dir, second.dir]);

    const findings = await stores.validate();

    expect(findings.map(({ code, storeId }) => ({ code, storeId }))).toStrictEqual([
      { code: 'schema', storeId: 'first' },
      { code: 'duplicate-id', storeId: 'first' },
      { code: 'duplicate-id', storeId: 'second' },
    ]);
    const storeFindings = await stores.stores[0]?.validate();
    expect(storeFindings?.map(({ code, storeId }) => ({ code, storeId }))).toStrictEqual([
      { code: 'schema', storeId: 'first' },
    ]);
  });

  it('warns about an identifier that two entities of one store share', async () => {
    const entity = (id: string) =>
      renderRecord({
        id,
        'record-type': 'entity',
        kind: 'company',
        identifiers: [{ scheme: 'email-domain', value: 'example.com' }],
      });
    const findings = await validateTree({
      [`records/a--${IDS.a}.md`]: entity(IDS.a),
      [`records/b--${IDS.b}.md`]: entity(IDS.b),
    });

    expect(findings.map(({ code, severity }) => ({ code, severity }))).toStrictEqual([
      { code: 'duplicate-identifier', severity: 'warning' },
      { code: 'duplicate-identifier', severity: 'warning' },
    ]);
  });

  it('warns about a slug that two records of one type and kind share', async () => {
    const findings = await validateTree({
      [`records/x/same--${IDS.a}.md`]: renderRecord({ id: IDS.a }),
      [`records/y/same--${IDS.b}.md`]: renderRecord({ id: IDS.b }),
    });

    expect(findings.map(({ code, severity }) => ({ code, severity }))).toStrictEqual([
      { code: 'duplicate-slug', severity: 'warning' },
      { code: 'duplicate-slug', severity: 'warning' },
    ]);
  });

  it('reports an id that differs from the ULID of the filename', async () => {
    const findings = await validateTree({ [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.b }) });

    expect(summarize(findings)).toStrictEqual([{ code: 'id-filename-mismatch', field: 'id' }]);
  });

  it('reports a file under records/ that is neither a record nor a sidecar, and an unreadable record', async () => {
    const findings = await validateTree(
      {
        'records/notes.txt': 'stray',
        'records/accounts/a/todo.md': 'sidecar',
        [`records/broken--${IDS.a}.md`]: 'no frontmatter',
      },
      { sidecars: ['accounts/*/todo.md'] },
    );

    expect(findings.map(({ code, path: file }) => ({ code, path: file }))).toStrictEqual([
      { code: 'schema', path: `records/broken--${IDS.a}.md` },
      { code: 'not-a-record', path: 'records/notes.txt' },
    ]);
  });

  it('reports a record of an undeclared type and of an undeclared kind', async () => {
    const findings = await validateTree(
      {
        [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.a, 'record-type': 'observation' }),
        [`records/b--${IDS.b}.md`]: renderRecord({ id: IDS.b, 'record-type': 'entity', kind: 'robot' }),
      },
      { 'record-types': { assertion: {}, entity: { kinds: { person: {} } } } },
    );

    expect(summarize(findings)).toStrictEqual([
      { code: 'unknown-record-type', field: 'record-type' },
      { code: 'unknown-kind', field: 'kind' },
    ]);
  });

  it('reports an unsupported spec-version and validates that store no further', async () => {
    const findings = await validateTree(
      { [`records/a--${IDS.a}.md`]: renderRecord({ id: IDS.b }) },
      { 'spec-version': 2 },
    );

    expect(summarize(findings)).toStrictEqual([{ code: 'unsupported-spec-version', field: 'spec-version' }]);
  });

  it('reports a manifest key that the format does not define', async () => {
    const findings = await validateTree({}, { colour: 'blue' });

    expect(findings).toStrictEqual([expect.objectContaining({ code: 'schema', path: 'store.yaml' })]);
  });

  it('applies an overlay that closes a type, rejecting a misspelled field and accepting the common fields', async () => {
    const overlay = {
      allOf: [{ $ref: getCoreSchemaId('common') }, { $ref: getCoreSchemaId('document') }],
      properties: { kind: { enum: ['contract'] } },
      unevaluatedProperties: false,
    };
    const findings = await validateTree(
      {
        'schemas/document.overlay.json': JSON.stringify(overlay),
        [`records/a--${IDS.a}.md`]: renderRecord({
          id: IDS.a,
          'record-type': 'document',
          kind: 'contract',
          tags: ['x'],
          sources: [{ url: 'https://example.com' }],
        }),
        [`records/b--${IDS.b}.md`]: renderRecord({ id: IDS.b, 'record-type': 'document', kind: 'contract', fiel: 'x' }),
      },
      { 'record-types': { document: { schema: 'schemas/document.overlay.json' } } },
    );

    expect(summarize(findings)).toStrictEqual([{ code: 'schema', field: 'fiel' }]);
  });

  it('applies an overlay that closes the task type, accepting progress only on an open task', async () => {
    const overlay = {
      allOf: [{ $ref: getCoreSchemaId('common') }, { $ref: getCoreSchemaId('task') }],
      unevaluatedProperties: false,
    };
    const findings = await validateTree(
      {
        'schemas/task.overlay.json': JSON.stringify(overlay),
        [`records/a--${IDS.a}.md`]: renderRecord({
          id: IDS.a,
          'record-type': 'task',
          kind: 'request',
          status: 'open',
          progress: 'waiting',
        }),
        [`records/b--${IDS.b}.md`]: renderRecord({
          id: IDS.b,
          'record-type': 'task',
          kind: 'request',
          status: 'done',
          progress: 'waiting',
          'closed-by': [`a--${IDS.a}`],
        }),
      },
      { 'record-types': { task: { schema: 'schemas/task.overlay.json' } } },
    );

    expect(findings.every((finding) => finding.path === `records/b--${IDS.b}.md`)).toBe(true);
    expect(summarize(findings)).toContainEqual({ code: 'schema', field: 'progress' });
  });

  it('opens a store whose local type has a recursive schema, and collects the references above the cycle', async () => {
    const schema = {
      $defs: {
        node: {
          type: 'object',
          properties: {
            owner: {
              $ref: `${getCoreSchemaId('common')}#/$defs/reference`,
              'x-memex-ref': { 'record-type': 'entity' },
            },
            children: { type: 'array', items: { $ref: '#/$defs/node' } },
          },
        },
      },
      properties: { root: { $ref: '#/$defs/node' } },
    };
    const findings = await validateTree(
      {
        'schemas/tree.json': JSON.stringify(schema),
        [`records/a--${IDS.a}.md`]: renderRecord({
          id: IDS.a,
          'record-type': 'tree',
          root: { owner: `x--${IDS.c}`, children: [{ children: [] }] },
        }),
      },
      { 'record-types': { tree: { schema: 'schemas/tree.json' } } },
    );

    expect(summarize(findings)).toStrictEqual([{ code: 'unresolved-reference', field: 'root' }]);
  });

  it('reports an overlay that uses an unknown keyword as a schema finding on the overlay', async () => {
    const findings = await validateTree(
      { 'schemas/bad.json': JSON.stringify({ properties: {}, colour: 'blue' }) },
      { 'record-types': { document: { schema: 'schemas/bad.json' } } },
    );

    expect(findings.map(({ code, path: file }) => ({ code, path: file }))).toStrictEqual([
      { code: 'schema', path: 'schemas/bad.json' },
    ]);
  });

  it('runs the store checks after the core checks and reports their findings as they are', async () => {
    const finding: Finding = { code: 'test-store/always', severity: 'warning', path: 'store.yaml', message: 'x' };
    using tree = createStoreTree({});
    const stores = await openStores([tree.dir]);

    await expect(stores.validate({ checks: [() => [finding]] })).resolves.toStrictEqual([finding]);
  });
});

// region | Helpers

function createStoreTree(files: Record<string, string>, manifest: Record<string, unknown> = {}): TempTree {
  return createTempTree({ 'store.yaml': renderManifest(manifest), ...files }, { prefix: 'memex-validate-' });
}

function summarize(findings: readonly Finding[]): Array<{ code: string; field: string | undefined }> {
  return findings.map(({ code, field }) => ({ code, field }));
}

async function validateTree(files: Record<string, string>, manifest: Record<string, unknown> = {}): Promise<Finding[]> {
  using tree = createStoreTree(files, manifest);
  const stores = await openStores([tree.dir]);
  return await stores.validate();
}

// endregion | Helpers
