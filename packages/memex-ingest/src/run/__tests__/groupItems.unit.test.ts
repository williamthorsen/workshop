import { describe, expect, it } from 'vitest';

import type { Item } from '../../model/types.ts';
import { groupItems } from '../groupItems.ts';

describe(groupItems, () => {
  it('groups by source and group id, oldest item first, and orders groups by their oldest item', () => {
    const groups = groupItems([
      buildItem('mail', 't1', 'm2', '2026-12-02T10:00:00Z'),
      buildItem('chat', 't1', 'c1', '2026-12-02T09:00:00Z'),
      buildItem('mail', 't1', 'm1', '2026-12-02T08:00:00Z'),
      buildItem('mail', 't2', 'm3', '2026-12-02T09:00:00Z'),
    ]);

    expect(groups.map((group) => [group.source, group.id, group.items.map((item) => item.id)])).toStrictEqual([
      ['mail', 't1', ['m1', 'm2']],
      ['chat', 't1', ['c1']],
      ['mail', 't2', ['m3']],
    ]);
  });
});

// region | Helpers

/** Returns an item with the given identity and time. */
function buildItem(source: string, group: string, id: string, time: string): Item {
  return { source, group, id, time, sender: 'ann@example.com', labels: [], text: '' };
}

// endregion | Helpers
