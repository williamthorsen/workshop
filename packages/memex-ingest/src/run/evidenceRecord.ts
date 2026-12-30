import path from 'node:path';

import type { MemexRecord } from '@williamthorsen/memex';

import type { Item } from '../model/types.ts';
import { readAddress } from './readAddress.ts';

/**
 * Builds the fields of an item's evidence record from the item alone: its title from the source, the sender, and the
 * time, its date from `occurred-at` or the time, and external refs that name the item and its group. The record
 * stores no body, because the source keeps the original.
 */
export function buildEvidenceFields(
  item: Item,
  evidence: { readonly recordType: string; readonly kind: string },
  now: Date,
): Record<string, unknown> {
  return {
    'record-type': evidence.recordType,
    kind: evidence.kind,
    title: `${item.source} item from ${readAddress(item.sender)} at ${item.time}`,
    'created-at': formatTimestamp(now),
    date: toRecordDate(item.occurredAt ?? item.time),
    'external-refs': [
      { system: item.source, kind: 'item', ref: item.id },
      { system: item.source, kind: 'group', ref: item.group },
    ],
  };
}

/** Formats a time as memex's UTC timestamp, `YYYY-MM-DDTHH:MM:SSZ`. */
export function formatTimestamp(at: Date): string {
  return at.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/** Returns the reference to a record, the stem of its filename. */
export function readReference(record: MemexRecord): string {
  return path.posix.basename(record.path, '.md');
}

// region | Helpers

/** Converts a date-time with any offset to a UTC timestamp, and keeps a calendar date as it is. */
function toRecordDate(value: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : formatTimestamp(new Date(value));
}

// endregion | Helpers
