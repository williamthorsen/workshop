import { openStores } from '@williamthorsen/memex';
import { describe, expect, it } from 'vitest';

import type { ContextConfig } from '../../config/readIngestConfig.ts';
import type { Group } from '../../model/types.ts';
import { buildItem } from '../../test-utils/buildItem.ts';
import { createIngestStore, renderRecordFile } from '../../test-utils/createIngestStore.ts';
import { gatherContext } from '../gatherContext.ts';

const IDS = {
  evidence: '01JH0000000000000000000001',
  payment: '01JH0000000000000000000002',
  ann: '01JH0000000000000000000003',
  request: '01JH0000000000000000000004',
  cancelled: '01JH0000000000000000000005',
  meeting: '01JH0000000000000000000006',
  older: '01JH0000000000000000000007',
} as const;

const FILES = {
  'records/evidence/m0--01JH0000000000000000000001.md': renderRecordFile({
    id: IDS.evidence,
    'record-type': 'document',
    kind: 'email',
    title: 'm0',
    'created-at': '2026-12-01T09:00:00Z',
    'external-refs': [
      { system: 'mail', kind: 'item', ref: 'm0' },
      { system: 'mail', kind: 'group', ref: 't1' },
    ],
  }),
  'records/task/pay--01JH0000000000000000000002.md': renderRecordFile({
    id: IDS.payment,
    'record-type': 'task',
    kind: 'payment',
    title: 'Pay',
    'created-at': '2026-12-01T09:00:00Z',
    status: 'open',
    sources: [`m0--${IDS.evidence}`],
  }),
  'records/people/ann--01JH0000000000000000000003.md': renderRecordFile({
    id: IDS.ann,
    'record-type': 'entity',
    kind: 'person',
    title: 'Ann',
    'created-at': '2026-01-01',
    contacts: [{ kind: 'email', value: 'ann@example.com' }],
  }),
  'records/task/ask--01JH0000000000000000000004.md': renderRecordFile({
    id: IDS.request,
    'record-type': 'task',
    kind: 'request',
    title: 'Ask',
    'created-at': '2026-11-20',
    status: 'open',
    participants: [{ entity: `ann--${IDS.ann}` }],
  }),
  'records/task/old--01JH0000000000000000000007.md': renderRecordFile({
    id: IDS.older,
    'record-type': 'task',
    kind: 'request',
    title: 'Old',
    'created-at': '2026-10-01',
    status: 'open',
    participants: [{ entity: `ann--${IDS.ann}` }],
  }),
  'records/task/gone--01JH0000000000000000000005.md': renderRecordFile({
    id: IDS.cancelled,
    'record-type': 'task',
    kind: 'request',
    title: 'Gone',
    'created-at': '2026-11-21',
    status: 'cancelled',
    participants: [{ entity: `ann--${IDS.ann}` }],
  }),
  'records/event/meet--01JH0000000000000000000006.md': renderRecordFile({
    id: IDS.meeting,
    'record-type': 'event',
    kind: 'meeting',
    title: 'Meet',
    'created-at': '2026-11-22',
    date: '2026-11-22',
    participants: [{ entity: `ann--${IDS.ann}` }],
  }),
};

const CONFIG: ContextConfig = {
  maxRecords: 50,
  senderContact: 'email',
  linked: [{ recordType: 'task', fields: { status: 'open' } }],
};

describe(gatherContext, () => {
  it("gathers the group's evidence, the records that cite it, the sender's entity, and its linked records", async () => {
    using tree = createIngestStore({ files: FILES });
    const stores = await openStores([tree.dir]);

    const context = gatherContext(stores, buildGroup('Ann <ANN@example.com>'), CONFIG);

    expect(context.records.map((record) => record.id)).toStrictEqual([
      IDS.evidence,
      IDS.payment,
      IDS.ann,
      IDS.request,
      IDS.older,
    ]);
    expect(context.senders).toStrictEqual([{ address: 'ann@example.com', entityIds: [IDS.ann] }]);
    expect(context.omitted).toBe(0);
  });

  it('lists a record once, at its first tier', async () => {
    using tree = createIngestStore({ files: FILES });
    const stores = await openStores([tree.dir]);

    const context = gatherContext(stores, buildGroup('ann@example.com'), {
      ...CONFIG,
      linked: [{ recordType: 'task', kind: 'payment', fields: {} }],
    });

    expect(context.records.map((record) => record.id)).toStrictEqual([IDS.evidence, IDS.payment, IDS.ann]);
  });

  it('cuts the context at the bound, keeping the higher tiers, and counts what it left out', async () => {
    using tree = createIngestStore({ files: FILES });
    const stores = await openStores([tree.dir]);

    const context = gatherContext(stores, buildGroup('ann@example.com'), { ...CONFIG, maxRecords: 4 });

    expect(context.records.map((record) => record.id)).toStrictEqual([IDS.evidence, IDS.payment, IDS.ann, IDS.request]);
    expect(context.omitted).toBe(1);
  });

  it("matches an entity whose stored contact differs from the sender's address in case", async () => {
    using tree = createIngestStore({
      files: {
        'records/people/bo--01JH0000000000000000000009.md': renderRecordFile({
          id: '01JH0000000000000000000009',
          'record-type': 'entity',
          kind: 'person',
          title: 'Bo',
          'created-at': '2026-01-01',
          contacts: [{ kind: 'email', value: 'Bo@Example.com' }],
        }),
      },
    });
    const stores = await openStores([tree.dir]);

    const context = gatherContext(stores, buildGroup('bo@EXAMPLE.com', 't2'), CONFIG);

    expect(context.senders).toStrictEqual([{ address: 'bo@example.com', entityIds: ['01JH0000000000000000000009'] }]);
  });

  it('reports a sender that no entity matches, and adds no entity for it', async () => {
    using tree = createIngestStore({ files: FILES });
    const stores = await openStores([tree.dir]);

    const context = gatherContext(stores, buildGroup('Bo <bo@example.com>', 't2'), CONFIG);

    expect(context.records).toStrictEqual([]);
    expect(context.senders).toStrictEqual([{ address: 'bo@example.com', entityIds: [] }]);
  });
});

// region | Helpers

/** Returns a group of source `mail` with one item from the given sender. */
function buildGroup(sender: string, id = 't1'): Group {
  return { source: 'mail', id, items: [buildItem({ id: 'm1', group: id, sender })] };
}

// endregion | Helpers
