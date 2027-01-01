import type { MemexRecord } from '@williamthorsen/memex';
import { describe, expect, it } from 'vitest';

import type { Group, WritableKind } from '../../model/types.ts';
import { buildItem } from '../../test-utils/buildItem.ts';
import { buildTriageState } from '../buildTriageState.ts';

const KINDS: WritableKind[] = [
  { recordType: 'event', actions: ['create'], guidance: 'Something that happened on a date.', schema: {} },
  { recordType: 'document', kind: 'tax-return', actions: ['create', 'update'], schema: {} },
];

describe(buildTriageState, () => {
  it('lists the kinds, then the context records and the items as JSON', () => {
    const record: MemexRecord = {
      id: 'r1',
      fields: { 'record-type': 'event', title: 'Filed' },
      body: 'Notes',
      path: 'records/event/filed--r1.md',
      storeId: 'store',
      version: 'v1',
    };
    const group: Group = {
      source: 'mail',
      id: 't1',
      items: [buildItem({ labels: ['INBOX'], occurredAt: '2026-12-01' })],
    };

    expect(buildTriageState(group, [record], KINDS, 100)).toBe(
      [
        'Writable kinds of the store:',
        '- event: Something that happened on a date.',
        '- document/tax-return',
        '',
        '<context>',
        JSON.stringify(
          [{ id: 'r1', path: 'records/event/filed--r1.md', fields: record.fields, body: 'Notes' }],
          null,
          2,
        ),
        '</context>',
        '',
        '<items>',
        JSON.stringify(
          [
            {
              id: 'm1',
              time: '2026-12-02T10:00:00Z',
              sender: 'Ann <ann@example.com>',
              labels: ['INBOX'],
              text: 'Hello',
            },
          ],
          null,
          2,
        ),
        '</items>',
      ].join('\n'),
    );
  });

  it('keeps the newest items whole within the text bound, cuts the oldest kept one, and drops the rest', () => {
    const group: Group = {
      source: 'mail',
      id: 't1',
      items: [
        buildItem({ id: 'm1', text: 'aaaaaaaaaa' }),
        buildItem({ id: 'm2', text: 'bbbbbbbbbb' }),
        buildItem({ id: 'm3', text: 'cccccccccc' }),
      ],
    };

    const state = buildTriageState(group, [], KINDS, 14);

    expect(readItems(state)).toStrictEqual([
      { id: 'm2', text: 'bbbb' },
      { id: 'm3', text: 'cccccccccc' },
    ]);
  });

  it('keeps no older item once the newest fill the bound exactly', () => {
    const group: Group = {
      source: 'mail',
      id: 't1',
      items: [buildItem({ id: 'm1', text: 'aaaa' }), buildItem({ id: 'm2', text: 'bbbbbbbbbb' })],
    };

    expect(readItems(buildTriageState(group, [], KINDS, 10))).toStrictEqual([{ id: 'm2', text: 'bbbbbbbbbb' }]);
  });
});

// region | Helpers

/** Returns the id and text of each item in a state's `<items>` block. */
function readItems(state: string): unknown {
  const match = /<items>\n([\s\S]*)\n<\/items>/.exec(state);
  const items: unknown = JSON.parse(match?.[1] ?? 'null');
  if (!Array.isArray(items)) throw new TypeError('the state has no items block');
  return items.map((item: { id: string; text: string }) => ({ id: item.id, text: item.text }));
}

// endregion | Helpers
