import type { Watermark, WatermarkItem } from '../model/types.ts';
import { compareCodePoints } from '../text/compareCodePoints.ts';

/**
 * Returns the watermark that covers what `previous` covers and the `handled` items too. Without a `boundary`, every
 * new item of the source was handled: The time moves to the newest handled item, and every handled item is listed,
 * so that an exact read from the new cursor, which can return an item that arrived during this read with any time,
 * reads none of them as new. With a `boundary`, the run stopped before the source's group whose oldest new item is at
 * it: The time moves to the boundary, and every handled item at or after it is listed. A previous item is kept only
 * at or after the new time.
 */
export function advanceWatermark(previous: Watermark, handled: readonly WatermarkItem[], boundary?: string): Watermark {
  const time = boundary ?? newestTime(previous.time, handled);
  const floor = Date.parse(time);
  const byId = new Map<string, WatermarkItem>();
  for (const item of previous.items) {
    if (Date.parse(item.time) >= floor) byId.set(item.id, { id: item.id, time: item.time });
  }
  for (const item of handled) {
    if (boundary === undefined || Date.parse(item.time) >= floor) byId.set(item.id, { id: item.id, time: item.time });
  }
  return { time, items: byId.values().toArray().toSorted(compareWatermarkItems) };
}

/** Reports whether a watermark covers an item: its time is earlier than the watermark's, or its id is listed. */
export function isCovered(watermark: Watermark, item: WatermarkItem): boolean {
  return Date.parse(item.time) < Date.parse(watermark.time) || isListed(watermark, item);
}

/** Reports whether a watermark lists an item's id, whatever the item's time. */
export function isListed(watermark: Watermark, item: WatermarkItem): boolean {
  return watermark.items.some((listed) => listed.id === item.id);
}

/**
 * Returns the watermark that lists the `handled` items beside those that `previous` lists, keeping its time and
 * pruning none, so that an exact read that resumes from the same cursor reads none of them as new.
 */
export function listInWatermark(previous: Watermark, handled: readonly WatermarkItem[]): Watermark {
  const byId = new Map<string, WatermarkItem>();
  for (const item of [...previous.items, ...handled]) byId.set(item.id, { id: item.id, time: item.time });
  return { time: previous.time, items: byId.values().toArray().toSorted(compareWatermarkItems) };
}

// region | Helpers

/** Orders watermark items by time, then by id. */
function compareWatermarkItems(a: WatermarkItem, b: WatermarkItem): number {
  return Date.parse(a.time) - Date.parse(b.time) || compareCodePoints(a.id, b.id);
}

/** Returns the latest of a time and the times of some items, keeping the string of the one that is latest. */
function newestTime(time: string, items: readonly WatermarkItem[]): string {
  let newest = time;
  for (const item of items) {
    if (Date.parse(item.time) > Date.parse(newest)) newest = item.time;
  }
  return newest;
}

// endregion | Helpers
