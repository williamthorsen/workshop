import type { Group, Item, SourceState } from '../model/types.ts';
import { advanceWatermark, listInWatermark } from '../state/watermark.ts';
import type { SourceRun } from './readSourceRun.ts';

/**
 * Computes the next entry of each source whose read was complete, treating a group outside `settled` as not judged;
 * the entries of the other sources stay as they are.
 */
export function advanceSources(
  runs: readonly SourceRun[],
  settled: ReadonlySet<Group>,
  groups: readonly Group[],
  now: string,
): Map<string, { entry: SourceState; finished: boolean }> {
  const advanced = new Map<string, { entry: SourceState; finished: boolean }>();
  for (const run of runs) {
    if (run.read.status === 'complete') advanced.set(run.source.id, advanceComplete(run, settled, groups, now));
  }
  return advanced;
}

/** Returns the entries of the sources that `advanceSources` advanced, by source id. */
export function collectEntries(advanced: ReadonlyMap<string, { entry: SourceState }>): Record<string, SourceState> {
  return Object.fromEntries(advanced.entries().map(([id, { entry }]) => [id, entry]));
}

// region | Helpers

/** Computes a complete source's next entry, and whether every one of its groups was judged. */
function advanceComplete(
  run: SourceRun,
  judgedGroups: ReadonlySet<Group>,
  groups: readonly Group[],
  now: string,
): { entry: SourceState; finished: boolean } {
  const own = groups.filter((group) => group.source === run.source.id);
  const unjudged = own.filter((group) => !judgedGroups.has(group));
  const handled = [
    ...run.excluded,
    ...run.recorded,
    ...own.filter((group) => judgedGroups.has(group)).flatMap((group) => group.items),
  ];
  const previousCursor = run.previous?.cursor ?? null;

  const boundary = findOldest(unjudged.flatMap((group) => group.items));
  if (boundary === undefined) {
    const cursor = run.read.cursor === undefined ? previousCursor : run.read.cursor;
    return { entry: { cursor, watermark: advanceWatermark(run.start, handled), readAt: now }, finished: true };
  }
  return {
    entry: {
      cursor: previousCursor,
      watermark:
        run.read.exact === true
          ? listInWatermark(run.start, handled)
          : advanceWatermark(run.start, handled, boundary.time),
      readAt: run.previous?.readAt ?? null,
    },
    finished: false,
  };
}

/** Returns the oldest of some items, or `undefined` when there are none. */
function findOldest(items: readonly Item[]): Item | undefined {
  let oldest: Item | undefined;
  for (const item of items) {
    if (oldest === undefined || Date.parse(item.time) < Date.parse(oldest.time)) oldest = item;
  }
  return oldest;
}

// endregion | Helpers
