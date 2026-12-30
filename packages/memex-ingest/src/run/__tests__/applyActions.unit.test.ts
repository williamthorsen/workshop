import { openStores } from '@williamthorsen/memex';
import { describe, expect, it } from 'vitest';

import { parseIngestConfig } from '../../config/readIngestConfig.ts';
import { resolveWritableKinds } from '../../config/resolveWritableKinds.ts';
import type { Action, Group } from '../../model/types.ts';
import { buildItem } from '../../test-utils/buildItem.ts';
import { createIngestStore, renderRecordFile, WRITING_CONFIG } from '../../test-utils/createIngestStore.ts';
import { applyActions } from '../applyActions.ts';

const NOW = new Date('2026-12-02T12:00:00.000Z');
const TASK = '01JH0000000000000000000002';
const ANN = '01JH0000000000000000000003';

const FILES = {
  'records/task/pay-the-bill--01JH0000000000000000000002.md': renderRecordFile({
    id: TASK,
    'record-type': 'task',
    kind: 'payment',
    title: 'Pay the bill',
    'created-at': '2026-12-01T09:00:00Z',
    status: 'open',
  }),
  'records/people/ann--01JH0000000000000000000003.md': renderRecordFile({
    id: ANN,
    'record-type': 'entity',
    kind: 'person',
    title: 'Ann',
    'created-at': '2026-01-01',
    contacts: [{ kind: 'email', value: 'ann@example.com' }],
  }),
};

const GROUP: Group = {
  source: 'mail',
  id: 't1',
  items: [
    buildItem({ id: 'm1' }),
    buildItem({ id: 'm2', time: '2026-12-02T11:00:00+01:00', occurredAt: '2026-11-30' }),
  ],
};

const PAYMENT = { 'record-type': 'task', kind: 'payment', title: 'Pay the invoice', status: 'open' };

describe(applyActions, () => {
  it('creates a record that cites the evidence record of each of its items, and writes valid records', async () => {
    using tree = createIngestStore({ files: FILES });

    const result = await apply(tree.dir, [{ action: 'create', items: ['m1', 'm2'], fields: PAYMENT }]);

    expect(result.rejections).toStrictEqual([]);
    expect(
      result.writes.map(({ action, items, recordType, evidence }) => ({ action, items, recordType, evidence })),
    ).toStrictEqual([
      { action: 'create', items: ['m1'], recordType: 'document', evidence: true },
      { action: 'create', items: ['m2'], recordType: 'document', evidence: true },
      { action: 'create', items: ['m1', 'm2'], recordType: 'task', evidence: false },
    ]);
    const [first, second, task] = result.writes.map((write) => result.stores.get(write.id));
    expect(task?.fields).toMatchObject({
      ...PAYMENT,
      'created-at': '2026-12-02T12:00:00Z',
      sources: [stemOf(first?.path), stemOf(second?.path)],
    });
    expect(first?.fields).toMatchObject({
      kind: 'email',
      title: 'mail item from ann@example.com at 2026-12-02T10:00:00Z',
      date: '2026-12-02T10:00:00Z',
      'external-refs': [
        { system: 'mail', kind: 'item', ref: 'm1' },
        { system: 'mail', kind: 'group', ref: 't1' },
      ],
    });
    expect(first?.body).toBe('');
    expect(second?.fields['date']).toBe('2026-11-30');
    await expect(result.stores.validate()).resolves.toStrictEqual([]);
  });

  it('closes a task through an update whose closed-by cites the evidence record of the item', async () => {
    using tree = createIngestStore({ files: FILES });

    const result = await apply(tree.dir, [
      {
        action: 'update',
        items: ['m1'],
        id: TASK,
        fields: { status: 'done', 'closed-at': '2026-12-02', 'closed-by': [{ 'evidence-of': 'm1' }] },
      },
    ]);

    expect(result.rejections).toStrictEqual([]);
    const evidence = stemOf(result.writes[0]?.path);
    expect(result.stores.get(TASK)?.fields).toMatchObject({
      status: 'done',
      'closed-by': [evidence],
      sources: [evidence],
    });
    expect(result.writes.map((write) => write.action)).toStrictEqual(['create', 'update']);
    await expect(result.stores.validate()).resolves.toStrictEqual([]);
  });

  it('reuses an evidence record across actions, and appends to the sources of an updated record', async () => {
    using tree = createIngestStore({ files: FILES });

    const result = await apply(tree.dir, [
      { action: 'create', items: ['m1'], fields: PAYMENT },
      { action: 'update', items: ['m1'], id: TASK, fields: { progress: 'waiting' } },
      { action: 'update', items: ['m1', 'm2'], id: TASK, fields: {} },
    ]);

    const evidence = result.writes.filter((write) => write.evidence);
    expect(evidence.map((write) => write.items)).toStrictEqual([['m1'], ['m2']]);
    expect(result.stores.get(TASK)?.fields['sources']).toStrictEqual(evidence.map((write) => stemOf(write.path)));
  });

  it('reports a proposal without writing anything', async () => {
    using tree = createIngestStore({ files: FILES });

    const result = await apply(tree.dir, [
      { action: 'propose', items: ['m1'], summary: 'Add Bo', fields: { 'record-type': 'entity' } },
    ]);

    expect(result.proposals).toStrictEqual([
      {
        origin: 'judge',
        source: 'mail',
        group: 't1',
        items: ['m1'],
        summary: 'Add Bo',
        fields: { 'record-type': 'entity' },
      },
    ]);
    expect(result.writes).toStrictEqual([]);
  });

  it.each<[string, Action, string]>([
    ['an action without items', { action: 'create', items: [], fields: PAYMENT }, 'names no items'],
    ['an item outside the group', { action: 'create', items: ['m9'], fields: PAYMENT }, 'outside the group: m9'],
    [
      'an evidence-of outside the group',
      { action: 'create', items: ['m1'], fields: { ...PAYMENT, tags: [{ 'evidence-of': 'm9' }] } },
      'outside the group: m9',
    ],
    [
      'a provenance field',
      { action: 'create', items: ['m1'], fields: { ...PAYMENT, sources: ['x'], id: 'y' } },
      'sets fields that the run sets itself: id, sources',
    ],
    [
      'a create without a record-type',
      { action: 'create', items: ['m1'], fields: { title: 'x' } },
      'needs a record-type',
    ],
    [
      'a create of a kind that is not writable',
      { action: 'create', items: ['m1'], fields: { 'record-type': 'entity', kind: 'person', title: 'Bo' } },
      'no writable kind allows create of entity/person',
    ],
    [
      'an update outside the context',
      { action: 'update', items: ['m1'], id: '01JH0000000000000000000009', fields: {} },
      'not in the context',
    ],
    [
      'an update that changes the kind',
      { action: 'update', items: ['m1'], id: TASK, fields: { kind: 'request' } },
      'may not change record-type or kind',
    ],
    [
      'a record that memex refuses',
      { action: 'create', items: ['m1'], fields: { ...PAYMENT, status: 'late' } },
      'memex refused',
    ],
  ])('rejects %s and writes nothing', async (_label, action, reason) => {
    using tree = createIngestStore({ files: FILES });

    const result = await apply(tree.dir, [action]);

    expect(result.writes).toStrictEqual([]);
    expect(result.rejections).toHaveLength(1);
    expect(result.rejections[0]?.reason).toContain(reason);
    expect(result.stores.list({ recordType: 'document' })).toStrictEqual([]);
  });

  it('rejects an update of a kind that allows only create', async () => {
    const request = '01JH0000000000000000000004';
    using tree = createIngestStore({
      files: {
        ...FILES,
        'records/task/ask--01JH0000000000000000000004.md': renderRecordFile({
          id: request,
          'record-type': 'task',
          kind: 'request',
          title: 'Ask',
          'created-at': '2026-12-01',
          status: 'open',
        }),
      },
    });

    const result = await apply(
      tree.dir,
      [{ action: 'update', items: ['m1'], id: request, fields: { status: 'cancelled' } }],
      [request],
    );

    expect(result.rejections.map((rejection) => rejection.reason)).toStrictEqual([
      'no writable kind allows update of task/request',
    ]);
  });

  it("names memex's findings in the rejection", async () => {
    using tree = createIngestStore({ files: FILES });

    const result = await apply(tree.dir, [{ action: 'create', items: ['m1'], fields: { ...PAYMENT, status: 'late' } }]);

    expect(result.rejections[0]?.findings?.length).toBeGreaterThan(0);
  });
});

// region | Helpers

/** Applies actions to the group `GROUP` in the store at `dir`, with the task and Ann in the context by default. */
async function apply(dir: string, actions: readonly Action[], contextIds: readonly string[] = [TASK, ANN]) {
  const stores = await openStores([dir]);
  const [store] = stores.stores;
  if (store === undefined) throw new Error('openStores returned no store');
  const config = parseIngestConfig(WRITING_CONFIG, 'ingest/config.yaml');
  return applyActions({
    stores,
    group: GROUP,
    actions,
    context: contextIds.map((id) => stores.get(id)).filter((record) => record !== undefined),
    kinds: resolveWritableKinds(config, store, 'ingest/config.yaml'),
    evidence: { recordType: 'document', kind: 'email' },
    now: NOW,
  });
}

/** Returns the filename stem of a record path. */
function stemOf(file: string | undefined): string | undefined {
  return file?.split('/').at(-1)?.replace(/\.md$/, '');
}

// endregion | Helpers
