import type { MemexRecord, StoreSet } from '@williamthorsen/memex';

import type { ContextConfig, LinkedRecords } from '../config/readIngestConfig.ts';
import type { Group } from '../model/types.ts';
import { readAddress } from './readAddress.ts';

/** The records that a run gathered for one group, and the entity that each of the group's senders matched. */
export interface GroupContext {
  /** At most the config's `maxRecords` records, in priority order. */
  readonly records: readonly MemexRecord[];
  /** Each distinct sender address of the group, lowercased, with the ids of the entities that it matched. */
  readonly senders: readonly { readonly address: string; readonly entityIds: readonly string[] }[];
  /** The records that the bound left out. */
  readonly omitted: number;
}

/**
 * Gathers a group's context in priority order: the evidence records of the group, the records that cite them, the
 * entities whose contact matches a sender's address, ignoring case, and the records of the `linked` kinds that
 * reference those entities. Each tier is ordered newest first by `created-at`; a record appears once, at its first
 * tier, and the list is cut at the bound.
 */
export function gatherContext(stores: StoreSet, group: Group, config: ContextConfig): GroupContext {
  const evidence = sortNewestFirst(stores.findByExternalRef(group.source, group.id, 'group'));
  const citing = sortNewestFirst(evidence.flatMap((record) => stores.referrers(record.id)));

  const addresses = [...new Set(group.items.map((item) => readAddress(item.sender).toLowerCase()))];
  const senders = addresses.map((address) => ({
    address,
    entities: findEntitiesByContact(stores, config.senderContact, address),
  }));
  const entities = sortNewestFirst(senders.flatMap((sender) => sender.entities));
  const linked = sortNewestFirst(
    entities.flatMap((entity) =>
      stores.referrers(entity.id).filter((record) => config.linked.some((rule) => matchesRule(record, rule))),
    ),
  );

  const unique = new Map<string, MemexRecord>();
  for (const record of [...evidence, ...citing, ...entities, ...linked]) {
    if (!unique.has(record.id)) unique.set(record.id, record);
  }
  const all = unique.values().toArray();
  return {
    records: all.slice(0, config.maxRecords),
    senders: senders.map((sender) => ({
      address: sender.address,
      entityIds: sender.entities.map((entity) => entity.id),
    })),
    omitted: Math.max(0, all.length - config.maxRecords),
  };
}

// region | Helpers

/** Returns the entities with a contact of the given kind whose value equals the lowercased address in any case. */
function findEntitiesByContact(stores: StoreSet, kind: string, address: string): MemexRecord[] {
  return stores.list({ recordType: 'entity' }).filter((entity) => {
    const contacts = entity.fields['contacts'];
    return (
      Array.isArray(contacts) &&
      contacts.some(
        (contact: unknown) =>
          typeof contact === 'object' &&
          contact !== null &&
          'kind' in contact &&
          'value' in contact &&
          contact.kind === kind &&
          typeof contact.value === 'string' &&
          contact.value.toLowerCase() === address,
      )
    );
  });
}

/** Reports whether a record has the rule's type and kind, and each of its listed field values. */
function matchesRule(record: MemexRecord, rule: LinkedRecords): boolean {
  if (record.fields['record-type'] !== rule.recordType) return false;
  if (rule.kind !== undefined && record.fields['kind'] !== rule.kind) return false;
  return Object.entries(rule.fields).every(([field, value]) => record.fields[field] === value);
}

/** Returns the time of a record's `created-at`, or 0 when it does not parse. */
function readCreatedAt(record: MemexRecord): number {
  const value = record.fields['created-at'];
  const time = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? 0 : time;
}

/** Returns the records ordered newest first by `created-at`, keeping the given order among equal times. */
function sortNewestFirst(records: readonly MemexRecord[]): MemexRecord[] {
  return records.toSorted((left, right) => readCreatedAt(right) - readCreatedAt(left));
}

// endregion | Helpers
