import fs from 'node:fs/promises';
import path from 'node:path';

import type { Finding, MemexRecord, Store, StoreSet } from '@williamthorsen/memex';

import type { Action, CreateAction, Group, Item, UpdateAction, WritableKind } from '../model/types.ts';
import { buildEvidenceFields, formatTimestamp, readReference } from './evidenceRecord.ts';
import type { ProposalOutcome, RejectionOutcome, WriteOutcome } from './outcomes.ts';

/** What applying one group's actions needs. */
export interface ApplyActionsInput {
  /** A snapshot of the opened store, which must be writable. */
  readonly stores: StoreSet;
  readonly group: Group;
  readonly actions: readonly Action[];
  /** The records that the judge received; an `update` may target only these. */
  readonly context: readonly MemexRecord[];
  readonly kinds: readonly WritableKind[];
  readonly evidence: { readonly recordType: string; readonly kind: string };
  /** The time that the run gives `created-at`. */
  readonly now: Date;
}

/** What applying one group's actions did, with a snapshot of the store that includes its writes. */
export interface ApplyActionsResult {
  readonly stores: StoreSet;
  readonly writes: readonly WriteOutcome[];
  readonly proposals: readonly ProposalOutcome[];
  readonly rejections: readonly RejectionOutcome[];
}

/**
 * Applies a group's actions in order: reports each `propose`, and checks each `create` and `update` against the
 * group's items, the writable kinds, and the context before writing it through memex. Each item on which a written
 * action rests gets one evidence record, which the record cites in `sources`, and `{ "evidence-of": "<item id>" }` in
 * an action's fields becomes a reference to that item's evidence record. A rejected action writes nothing, and the
 * evidence records created for it alone are removed.
 */
export async function applyActions(input: ApplyActionsInput): Promise<ApplyActionsResult> {
  let stores = input.stores;
  const writes: WriteOutcome[] = [];
  const proposals: ProposalOutcome[] = [];
  const rejections: RejectionOutcome[] = [];
  const contextIds = new Set(input.context.map((record) => record.id));
  const itemsById = new Map(input.group.items.map((item) => [item.id, item]));
  const where = { source: input.group.source, group: input.group.id };

  for (const action of input.actions) {
    if (action.action === 'propose') {
      proposals.push({
        origin: 'judge',
        ...where,
        items: action.items,
        summary: action.summary,
        ...(action.fields !== undefined && { fields: action.fields }),
        ...(action.body !== undefined && { body: action.body }),
      });
      continue;
    }

    const written = action;
    function reject(reason: string, findings?: readonly Finding[]): void {
      rejections.push({
        action: written.action,
        ...where,
        items: written.items,
        reason,
        ...(findings !== undefined && { findings: findings.map(describeFinding) }),
      });
    }

    const fields = action.fields ?? {};
    const referenced = collectEvidenceItems(fields);
    const problem =
      checkItems(action.items, referenced, itemsById) ??
      checkProvenanceFields(fields) ??
      (action.action === 'create'
        ? checkCreate(action, input.kinds)
        : checkUpdate(action, stores, contextIds, input.kinds));
    if (problem !== undefined) {
      reject(problem);
      continue;
    }

    const neededItems = [...new Set([...action.items, ...referenced])].map((id) => itemsById.get(id) ?? fail(id));
    const ensured = await ensureEvidence(stores, neededItems, input);
    stores = ensured.stores;
    if (!ensured.ok) {
      reject(ensured.reason, ensured.findings);
      continue;
    }

    const references = new Map(ensured.records.map(({ item, record }) => [item.id, readReference(record)]));
    const sources = action.items.map((id) => references.get(id) ?? fail(id));
    const resolved = resolveEvidenceReferences(fields, references);
    const result = await writeAction(requireStore(stores), action, resolved, sources, stores, input.now);
    if (!result.ok) {
      await removeRecords(requireStore(stores), ensured.created);
      stores = await stores.refresh();
      reject('memex refused the record', result.findings);
      continue;
    }

    for (const record of ensured.created) {
      writes.push(toWriteOutcome('create', where, [itemIdOf(ensured.records, record)], record, true));
    }
    writes.push(toWriteOutcome(action.action, where, action.items, result.record, false));
    stores = await stores.refresh();
  }

  return { stores, writes, proposals, rejections };
}

// region | Helpers

/** Fields that the run sets from the items, which an action may not set. */
const PROVENANCE_FIELDS = ['created-at', 'external-refs', 'id', 'sources'] as const;

/** Returns the reason that a `create` is not allowed, or `undefined`. */
function checkCreate(action: CreateAction, kinds: readonly WritableKind[]): string | undefined {
  const recordType = action.fields['record-type'];
  if (typeof recordType !== 'string') return 'a create needs a record-type';
  const kind = typeof action.fields['kind'] === 'string' ? action.fields['kind'] : undefined;
  if (findKind(kinds, recordType, kind, 'create') !== undefined) return undefined;
  return `no writable kind allows create of ${describeKind(recordType, kind)}`;
}

/** Returns the reason that an action's items or its `evidence-of` references are invalid, or `undefined`. */
function checkItems(
  items: readonly string[],
  referenced: readonly string[],
  itemsById: ReadonlyMap<string, Item>,
): string | undefined {
  if (items.length === 0) return 'the action names no items';
  const outside = [...items, ...referenced].filter((id) => !itemsById.has(id));
  if (outside.length > 0) return `the action names items outside the group: ${[...new Set(outside)].join(', ')}`;
  return undefined;
}

/** Returns the reason that an action sets a field that the run sets itself, or `undefined`. */
function checkProvenanceFields(fields: Readonly<Record<string, unknown>>): string | undefined {
  const set = PROVENANCE_FIELDS.filter((field) => Object.hasOwn(fields, field));
  return set.length === 0 ? undefined : `the action sets fields that the run sets itself: ${set.join(', ')}`;
}

/** Returns the reason that an `update` is not allowed, or `undefined`. */
function checkUpdate(
  action: UpdateAction,
  stores: StoreSet,
  contextIds: ReadonlySet<string>,
  kinds: readonly WritableKind[],
): string | undefined {
  const target = contextIds.has(action.id) ? stores.get(action.id) : undefined;
  if (target === undefined) return `the update targets ${action.id}, which is not in the context`;
  const fields = action.fields ?? {};
  if (Object.hasOwn(fields, 'record-type') || Object.hasOwn(fields, 'kind')) {
    return 'an update may not change record-type or kind';
  }
  const recordType = String(target.fields['record-type']);
  const kind = typeof target.fields['kind'] === 'string' ? target.fields['kind'] : undefined;
  if (findKind(kinds, recordType, kind, 'update') !== undefined) return undefined;
  return `no writable kind allows update of ${describeKind(recordType, kind)}`;
}

/** Returns the item ids that `evidence-of` placeholders in a value name, in order of appearance. */
function collectEvidenceItems(value: unknown): string[] {
  const placeholder = readPlaceholder(value);
  if (placeholder !== undefined) return [placeholder];
  if (Array.isArray(value)) return value.flatMap(collectEvidenceItems);
  if (isPlainObject(value)) return Object.values(value).flatMap(collectEvidenceItems);
  return [];
}

/** Describes a memex finding in one line. */
function describeFinding(finding: Finding): string {
  return finding.field === undefined ? finding.message : `${finding.field}: ${finding.message}`;
}

/** Describes a record type and kind, as `task/payment` or `event`. */
function describeKind(recordType: string, kind: string | undefined): string {
  return kind === undefined ? recordType : `${recordType}/${kind}`;
}

/**
 * Returns the evidence record of each item, creating those that do not exist yet, and a snapshot of the store that
 * includes them. On a refused evidence record, removes the ones that this call created.
 */
async function ensureEvidence(
  stores: StoreSet,
  items: readonly Item[],
  input: ApplyActionsInput,
): Promise<
  | {
      ok: true;
      stores: StoreSet;
      records: { item: Item; record: MemexRecord }[];
      created: MemexRecord[];
    }
  | { ok: false; stores: StoreSet; reason: string; findings: readonly Finding[] }
> {
  const store = requireStore(stores);
  const records: { item: Item; record: MemexRecord }[] = [];
  const created: MemexRecord[] = [];
  for (const item of items) {
    const existing = stores.findByExternalRef(item.source, item.id, 'item')[0];
    if (existing !== undefined) {
      records.push({ item, record: existing });
      continue;
    }
    const result = await store.create({ fields: buildEvidenceFields(item, input.evidence, input.now) });
    if (!result.ok) {
      await removeRecords(store, created);
      return {
        ok: false,
        stores: created.length > 0 ? await stores.refresh() : stores,
        reason: `memex refused the evidence record of ${item.id}`,
        findings: result.findings,
      };
    }
    records.push({ item, record: result.record });
    created.push(result.record);
  }
  return { ok: true, stores: created.length > 0 ? await stores.refresh() : stores, records, created };
}

/** Throws for an item id that an earlier check guarantees, so that reaching it is a defect. */
function fail(id: string): never {
  throw new Error(`item ${id} is not in the group`);
}

/** Returns the writable kind that allows the action on a type and kind, or `undefined`. */
function findKind(
  kinds: readonly WritableKind[],
  recordType: string,
  kind: string | undefined,
  action: 'create' | 'update',
): WritableKind | undefined {
  return kinds.find(
    (entry) =>
      entry.recordType === recordType &&
      (entry.kind === undefined || entry.kind === kind) &&
      entry.actions.includes(action),
  );
}

/** Reports whether a value is an object that is neither an array nor `null`. */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns the id of the item whose evidence record is the given one. */
function itemIdOf(records: readonly { item: Item; record: MemexRecord }[], record: MemexRecord): string {
  return records.find((entry) => entry.record.id === record.id)?.item.id ?? fail(record.id);
}

/** Returns the item id of a `{ "evidence-of": "<item id>" }` placeholder, or `undefined` for any other value. */
function readPlaceholder(value: unknown): string | undefined {
  if (!isPlainObject(value)) return undefined;
  const keys = Object.keys(value);
  const target = value['evidence-of'];
  return keys.length === 1 && typeof target === 'string' ? target : undefined;
}

/** Deletes the files of records that the run created, which memex's API does not offer to do. */
async function removeRecords(store: Store, records: readonly MemexRecord[]): Promise<void> {
  for (const record of records) await fs.rm(path.join(store.root, record.path));
}

/** Returns the store of a snapshot that the run opened from one directory. */
function requireStore(stores: StoreSet): Store {
  const [store] = stores.stores;
  if (store === undefined) throw new Error('the run opened no store');
  return store;
}

/** Returns a copy of a value with each `evidence-of` placeholder replaced by its item's evidence reference. */
function resolveEvidenceReferences(value: unknown, references: ReadonlyMap<string, string>): unknown {
  const placeholder = readPlaceholder(value);
  if (placeholder !== undefined) return references.get(placeholder) ?? fail(placeholder);
  if (Array.isArray(value)) return value.map((entry) => resolveEvidenceReferences(entry, references));
  if (isPlainObject(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, resolveEvidenceReferences(entry, references)]),
    );
  }
  return value;
}

/** Describes a written record as a write outcome. */
function toWriteOutcome(
  action: 'create' | 'update',
  where: { readonly source: string; readonly group: string },
  items: readonly string[],
  record: MemexRecord,
  evidence: boolean,
): WriteOutcome {
  const kind = record.fields['kind'];
  return {
    action,
    ...where,
    items,
    id: record.id,
    recordType: String(record.fields['record-type']),
    ...(typeof kind === 'string' && { kind }),
    path: record.path,
    evidence,
  };
}

/** Writes a checked action through memex, with `sources` set from its evidence records. */
async function writeAction(
  store: Store,
  action: CreateAction | UpdateAction,
  fields: unknown,
  sources: readonly string[],
  stores: StoreSet,
  now: Date,
) {
  const given = isPlainObject(fields) ? fields : {};
  const body = action.body === undefined ? {} : { body: action.body };
  if (action.action === 'create') {
    return store.create({ fields: { ...given, 'created-at': formatTimestamp(now), sources: [...sources] }, ...body });
  }
  const existing = stores.get(action.id)?.fields['sources'];
  const kept: readonly unknown[] = Array.isArray(existing) ? existing : [];
  const added = sources.filter((source) => !kept.includes(source));
  return store.update(action.id, { fields: { ...given, sources: [...kept, ...added] }, ...body });
}

// endregion | Helpers
