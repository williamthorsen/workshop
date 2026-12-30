import type { Group, Item } from '../model/types.ts';
import { compareCodePoints } from '../text/compareCodePoints.ts';

/**
 * Groups items by source and group id. Each group lists its items oldest first, and the groups are ordered by their
 * oldest item, then by source id, then by group id.
 */
export function groupItems(items: readonly Item[]): Group[] {
  const byKey = Map.groupBy(items, (item) => JSON.stringify([item.source, item.group]));
  const groups = byKey
    .values()
    .map((members) => {
      const sorted = members.toSorted(compareItems);
      const [first] = sorted;
      // `Map.groupBy` creates a key only for a member, so every group has a first item.
      if (first === undefined) throw new Error('empty group');
      return { source: first.source, id: first.group, items: sorted };
    })
    .toArray();
  return groups.toSorted(compareGroups);
}

// region | Helpers

/** Orders groups by their oldest item, then by source id, then by group id. */
function compareGroups(a: Group, b: Group): number {
  const [oldestA, oldestB] = [a.items[0], b.items[0]];
  const byTime =
    oldestA !== undefined && oldestB !== undefined ? Date.parse(oldestA.time) - Date.parse(oldestB.time) : 0;
  return byTime || compareCodePoints(a.source, b.source) || compareCodePoints(a.id, b.id);
}

/** Orders items by time, then by id. */
function compareItems(a: Item, b: Item): number {
  return Date.parse(a.time) - Date.parse(b.time) || compareCodePoints(a.id, b.id);
}

// endregion | Helpers
