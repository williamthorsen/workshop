import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import type { MemexRecord, RecordQuery } from '../model/types.ts';
import { compareCodePoints } from '../store/compareCodePoints.ts';
import type { NotFoundResult } from './getRecord.ts';
import { displayPath, openContainingStore, type OpenedStore, type UnopenableStore } from './openContainingStore.ts';
import { readRecordId } from './readRecordId.ts';

/** A record as a listing shows it: without its body, and with its path relative to the working directory. */
export interface ListedRecord {
  readonly id: string;
  readonly path: string;
  readonly storeId: string;
  readonly fields: Readonly<Record<string, unknown>>;
}

/** The records that a query found, ordered by path, or the reason that the query could not run. */
export type RecordsResult =
  NotFoundResult | UnopenableStore | { readonly kind: 'records'; readonly records: ListedRecord[] };

/**
 * What `memex record find` looks up: an identifier by its scheme and value, a contact by its kind and value, or an
 * external ref by its system and ref, optionally narrowed by its kind.
 */
export interface FindOptions {
  readonly cwd: string;
  readonly scheme: string | undefined;
  readonly contact: string | undefined;
  readonly value: string | undefined;
  readonly system: string | undefined;
  readonly ref: string | undefined;
  readonly refKind: string | undefined;
}

/**
 * Returns the entities with an identifier or a contact, or the records with an external ref, of the store that
 * contains the working directory. Throws a `UsageError` unless the options contain exactly one complete lookup.
 */
export async function findRecords(options: FindOptions): Promise<RecordsResult> {
  const lookup = readLookup(options);
  const opened = await openContainingStore(options.cwd, 'run memex record find inside a store');
  if (opened.kind === 'unopenable') return opened;
  return toRecordsResult(opened, runLookup(opened, lookup));
}

/** Returns the records of the store that contains the working directory that match every member of the query. */
export async function listRecords(options: {
  readonly cwd: string;
  readonly query: RecordQuery;
}): Promise<RecordsResult> {
  const opened = await openContainingStore(options.cwd, 'run memex record list inside a store');
  if (opened.kind === 'unopenable') return opened;
  return toRecordsResult(opened, opened.set.list(options.query));
}

/** Returns the records of the store that contains the working directory that reference the given one. */
export async function listReferrers(options: { readonly cwd: string; readonly id: string }): Promise<RecordsResult> {
  const id = readRecordId(options.id);
  const opened = await openContainingStore(options.cwd, 'run memex record referrers inside a store');
  if (opened.kind === 'unopenable') return opened;
  if (opened.set.get(id) === undefined) return { kind: 'not-found', store: opened.display, id };
  return toRecordsResult(opened, opened.set.referrers(id));
}

// region | Helpers

const LOOKUP_FORMS = 'pass --scheme or --contact with --value, or --system with --ref';

/** Returns what is missing from flags that do not combine, but do not complete, a lookup. */
function describeIncompleteLookup(options: FindOptions): string {
  const { scheme, contact, value, system, ref, refKind } = options;
  if (scheme !== undefined) return '--scheme and --value go together';
  if (contact !== undefined) return '--contact and --value go together';
  if (value !== undefined) return '--value goes with --scheme or --contact';
  if (system !== undefined || ref !== undefined) return '--system and --ref go together';
  if (refKind !== undefined) return '--ref-kind narrows --system with --ref';
  return 'nothing to find';
}

type Lookup =
  | { readonly kind: 'contact'; readonly contactKind: string; readonly value: string }
  | {
      readonly kind: 'external-ref';
      readonly system: string;
      readonly ref: string;
      readonly refKind: string | undefined;
    }
  | { readonly kind: 'identifier'; readonly scheme: string; readonly value: string };

/** Returns the one complete lookup that the flags give, or throws a `UsageError` that names the accepted forms. */
function readLookup(options: FindOptions): Lookup {
  const { scheme, contact, value, system, ref, refKind } = options;
  const usesValue = scheme !== undefined || contact !== undefined || value !== undefined;
  const usesExternalRef = system !== undefined || ref !== undefined || refKind !== undefined;
  if (usesValue && usesExternalRef)
    throw new UsageError(`an identifier or a contact and an external ref cannot be combined; ${LOOKUP_FORMS}`);
  if (scheme !== undefined && contact !== undefined)
    throw new UsageError(`an identifier and a contact cannot be combined; ${LOOKUP_FORMS}`);
  if (scheme !== undefined && value !== undefined) return { kind: 'identifier', scheme, value };
  if (contact !== undefined && value !== undefined) return { kind: 'contact', contactKind: contact, value };
  if (system !== undefined && ref !== undefined) return { kind: 'external-ref', system, ref, refKind };
  throw new UsageError(`${describeIncompleteLookup(options)}; ${LOOKUP_FORMS}`);
}

/** Returns the records of the opened store that the lookup finds. */
function runLookup(opened: OpenedStore, lookup: Lookup): MemexRecord[] {
  switch (lookup.kind) {
    case 'contact':
      return opened.set.findByContact(lookup.contactKind, lookup.value);
    case 'external-ref':
      return opened.set.findByExternalRef(lookup.system, lookup.ref, lookup.refKind);
    case 'identifier':
      return opened.set.findByIdentifier(lookup.scheme, lookup.value);
  }
}

/** Returns a record as a listing shows it. */
function toListedRecord(opened: OpenedStore, record: MemexRecord): ListedRecord {
  return { id: record.id, path: displayPath(opened, record.path), storeId: record.storeId, fields: record.fields };
}

/** Returns the records as a listing of the opened store, ordered by path. */
function toRecordsResult(opened: OpenedStore, records: readonly MemexRecord[]): RecordsResult {
  const listed = records.map((record) => toListedRecord(opened, record));
  return { kind: 'records', records: listed.toSorted((left, right) => compareCodePoints(left.path, right.path)) };
}

// endregion | Helpers
