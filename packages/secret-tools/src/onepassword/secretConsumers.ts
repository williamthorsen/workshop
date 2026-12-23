import { createHash } from 'node:crypto';

import { isRecord } from '@williamthorsen/toolbelt.objects';

/**
 * Adds a consumer to an item's JSON, returning a new item: The consumer becomes a field of the `consumers` section,
 * labelled with its address and without a push record, and the section is added when the item does not have it. An
 * item that already has the consumer is returned unchanged, with its push record.
 */
export function addConsumerField(item: Record<string, unknown>, address: string): Record<string, unknown> {
  const fields = readFields(item);
  if (fields.some((field) => isConsumerField(field, address))) return item;

  const existingSections: unknown = item['sections'];
  const sections: readonly unknown[] = Array.isArray(existingSections) ? existingSections : [];
  const hasSection = sections.some((section) => isRecord(section) && section['id'] === CONSUMERS_SECTION.id);

  return {
    ...item,
    fields: [...fields, { section: CONSUMERS_SECTION, type: 'STRING', label: address, value: '' }],
    sections: hasSection ? sections : [...sections, CONSUMERS_SECTION],
  };
}

/** Returns the fingerprint of a value that a push record stores: the first 16 hex characters of its SHA-256. */
export function fingerprintValue(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex').slice(0, FINGERPRINT_LENGTH);
}

/** Renders a push record as `<time> sha256:<fingerprint>`, with the time in UTC at second precision. */
export function formatPushRecord({ at, fingerprint }: { at: Date; fingerprint: string }): string {
  return `${at.toISOString().slice(0, 19)}Z sha256:${fingerprint}`;
}

/**
 * Parses a push record. A value that is not of the form that `formatPushRecord` writes, or whose time is not a real
 * instant, is `undefined`, since a person may edit the field in the 1Password app.
 */
export function parsePushRecord(value: unknown): PushRecord | undefined {
  if (typeof value !== 'string') return undefined;

  const match = PUSH_RECORD_PATTERN.exec(value);
  const pushedAt = match?.[1];
  const fingerprint = match?.[2];
  if (pushedAt === undefined || fingerprint === undefined) return undefined;

  const instant = new Date(pushedAt);
  if (Number.isNaN(instant.getTime()) || `${instant.toISOString().slice(0, 19)}Z` !== pushedAt) return undefined;

  return { fingerprint, pushedAt };
}

/** The last successful push to a consumer. */
export interface PushRecord {
  /** The fingerprint of the value pushed, as `fingerprintValue` computes it. */
  readonly fingerprint: string;
  /** The time of the push, as `YYYY-MM-DDTHH:MM:SSZ`. */
  readonly pushedAt: string;
}

/**
 * Reads every field of an item's `consumers` section, by its label and in the item's order. A label is not validated
 * as an address, so that a field added or renamed in the 1Password app is listed rather than refused.
 */
export function readConsumers(item: Record<string, unknown>): RecordedConsumer[] {
  return readFields(item)
    .filter(isInConsumersSection)
    .map((field) => ({
      address: typeof field['label'] === 'string' ? field['label'] : '',
      record: parsePushRecord(field['value']),
    }));
}

/** A consumer as an item records it, with its push record, which is `undefined` when it was never pushed. */
export interface RecordedConsumer {
  readonly address: string;
  readonly record: PushRecord | undefined;
}

/** Removes the consumer whose label is exactly the address, returning a new item; the section itself is kept. */
export function removeConsumerField(item: Record<string, unknown>, address: string): Record<string, unknown> {
  return { ...item, fields: readFields(item).filter((field) => !isConsumerField(field, address)) };
}

/**
 * Sets the push record of the consumer whose label is exactly the address, returning a new item. An item without
 * that consumer is returned unchanged, so that a consumer removed while it was pushed is not recorded again.
 */
export function setPushRecord(
  item: Record<string, unknown>,
  address: string,
  record: { at: Date; fingerprint: string },
): Record<string, unknown> {
  const value = formatPushRecord(record);

  return {
    ...item,
    fields: readFields(item).map((field) => (isConsumerField(field, address) ? { ...field, value } : field)),
  };
}

// region | Helpers

/** The section whose fields are the consumers, each labelled with its address. */
const CONSUMERS_SECTION = { id: 'consumers', label: 'Consumers' } as const;

const FINGERPRINT_LENGTH = 16;

const PUSH_RECORD_PATTERN = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z) sha256:([0-9a-f]{16})$/;

/** Returns whether a field is the consumer with the address. */
function isConsumerField(field: Record<string, unknown>, address: string): boolean {
  return isInConsumersSection(field) && field['label'] === address;
}

/** Returns whether a field belongs to the `consumers` section. */
function isInConsumersSection(field: Record<string, unknown>): boolean {
  const section = field['section'];

  return isRecord(section) && section['id'] === CONSUMERS_SECTION.id;
}

/** Returns an item's fields that are objects. */
function readFields(item: Record<string, unknown>): Array<Record<string, unknown>> {
  const fields = item['fields'];

  return Array.isArray(fields) ? fields.filter(isRecord) : [];
}

// endregion | Helpers
