import { openStores, type Store } from '@williamthorsen/memex';
import { describe, expect, it } from 'vitest';
import { stringify } from 'yaml';

import { createIngestStore, WRITING_CONFIG } from '../../test-utils/createIngestStore.ts';
import { IngestConfigError, parseIngestConfig } from '../readIngestConfig.ts';
import { resolveWritableKinds } from '../resolveWritableKinds.ts';

const FILE = 'ingest/config.yaml';

describe(resolveWritableKinds, () => {
  it("returns each kind with the store's composed schema", async () => {
    using tree = createIngestStore();
    const store = await openStore(tree.dir);

    const kinds = resolveWritableKinds(parseIngestConfig(WRITING_CONFIG, FILE), store, FILE);

    expect(kinds.map(({ schema: _schema, ...rest }) => rest)).toStrictEqual([
      { recordType: 'task', kind: 'payment', actions: ['create', 'update'], guidance: 'A bill to pay.' },
      { recordType: 'task', kind: 'request', actions: ['create'] },
      { recordType: 'entity', kind: 'person', actions: ['update'] },
    ]);
    expect(kinds[0]?.schema).toStrictEqual(store.schemaFor('task', 'payment'));
  });

  it('accepts any kind of a type that does not declare kinds', async () => {
    using tree = createIngestStore();
    const config = buildConfig([{ 'record-type': 'event', kind: 'meeting', actions: ['create'] }]);

    expect(resolveWritableKinds(config, await openStore(tree.dir), FILE)).toHaveLength(1);
  });

  it.each([
    ['an undeclared record type', [{ 'record-type': 'invoice', actions: ['create'] }], 'record type invoice'],
    ['an undeclared kind', [{ 'record-type': 'task', kind: 'chore', actions: ['create'] }], 'kind chore of task'],
    ['a missing kind of a type that declares kinds', [{ 'record-type': 'task', actions: ['create'] }], 'needs a kind'],
  ])('rejects %s, naming its entry', async (_label, kinds, message) => {
    using tree = createIngestStore();
    const store = await openStore(tree.dir);

    expect(() => resolveWritableKinds(buildConfig(kinds), store, FILE)).toThrow(IngestConfigError);
    expect(() => resolveWritableKinds(buildConfig(kinds), store, FILE)).toThrow(`/kinds/0: `);
    expect(() => resolveWritableKinds(buildConfig(kinds), store, FILE)).toThrow(message);
  });

  it('rejects an evidence kind that the store does not declare', async () => {
    using tree = createIngestStore();
    const config = buildConfig([], { kind: 'letter' });
    const store = await openStore(tree.dir);

    expect(() => resolveWritableKinds(config, store, FILE)).toThrow(
      '/evidence: store.yaml does not declare the kind letter of document',
    );
  });
});

// region | Helpers

/** Parses a config with the given kinds and evidence. */
function buildConfig(kinds: readonly unknown[], evidence?: unknown) {
  return parseIngestConfig(
    stringify({ start: '2026-12-01T00:00:00Z', budget: 1, kinds, evidence: evidence ?? { kind: 'email' } }),
    FILE,
  );
}

/** Opens the store at `dir` and returns it. */
async function openStore(dir: string): Promise<Store> {
  const set = await openStores([dir]);
  const [store] = set.stores;
  if (store === undefined) throw new Error('openStores returned no store');
  return store;
}

// endregion | Helpers
