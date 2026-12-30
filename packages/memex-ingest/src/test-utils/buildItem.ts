import type { Item } from '../model/types.ts';

/** Returns an item of source `mail` and group `t1` from Ann at 10:00 on 2 December 2026, with the given members. */
export function buildItem(overrides: Partial<Item> = {}): Item {
  return {
    source: 'mail',
    id: 'm1',
    group: 't1',
    time: '2026-12-02T10:00:00Z',
    sender: 'Ann <ann@example.com>',
    labels: [],
    text: 'Hello',
    ...overrides,
  };
}
