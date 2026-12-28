import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import type { MemexRecord, RecordQuery } from '../model/types.ts';
import { compareCodePoints } from './compareCodePoints.ts';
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

/** What `memex find` looks up: an identifier by its scheme and value, or an external ref by its system and ref. */
export interface FindOptions {
  readonly cwd: string;
  readonly scheme: string | undefined;
  readonly value: string | undefined;
  readonly system: string | undefined;
  readonly ref: string | undefined;
}

/**
 * Returns the entities with an identifier, or the records with an external ref, of the store that contains the
 * working directory. Throws a `UsageError` unless the options contain exactly one complete pair.
 */
export async function findRecords(options: FindOptions): Promise<RecordsResult> {
  const lookup = readLookup(options);
  const opened = await openContainingStore(options.cwd, 'run memex find inside a store');
  if (opened.kind === 'unopenable') return opened;
  const found =
    lookup.kind === 'identifier'
      ? opened.set.findByIdentifier(lookup.scheme, lookup.value)
      : opened.set.findByExternalRef(lookup.system, lookup.ref);
  return toRecordsResult(opened, found);
}

/** Returns the records of the store that contains the working directory that match every member of the query. */
export async function listRecords(options: {
  readonly cwd: string;
  readonly query: RecordQuery;
}): Promise<RecordsResult> {
  const opened = await openContainingStore(options.cwd, 'run memex list inside a store');
  if (opened.kind === 'unopenable') return opened;
  return toRecordsResult(opened, opened.set.list(options.query));
}

/** Returns the records of the store that contains the working directory that reference the given one. */
export async function listReferrers(options: { readonly cwd: string; readonly id: string }): Promise<RecordsResult> {
  const id = readRecordId(options.id);
  const opened = await openContainingStore(options.cwd, 'run memex referrers inside a store');
  if (opened.kind === 'unopenable') return opened;
  if (opened.set.get(id) === undefined) return { kind: 'not-found', store: opened.display, id };
  return toRecordsResult(opened, opened.set.referrers(id));
}

// region | Helpers

type Lookup =
  | { readonly kind: 'external-ref'; readonly system: string; readonly ref: string }
  | { readonly kind: 'identifier'; readonly scheme: string; readonly value: string };

/** Returns the one complete pair of lookup flags, or throws a `UsageError` that names the two accepted pairs. */
function readLookup(options: FindOptions): Lookup {
  const { scheme, value, system, ref } = options;
  const usesIdentifier = scheme !== undefined || value !== undefined;
  const usesExternalRef = system !== undefined || ref !== undefined;
  const pairs = 'pass --scheme with --value, or --system with --ref';
  if (usesIdentifier && usesExternalRef)
    throw new UsageError(`an identifier and an external ref cannot be combined; ${pairs}`);
  if (scheme !== undefined && value !== undefined) return { kind: 'identifier', scheme, value };
  if (system !== undefined && ref !== undefined) return { kind: 'external-ref', system, ref };
  if (usesIdentifier) throw new UsageError(`--scheme and --value go together; ${pairs}`);
  if (usesExternalRef) throw new UsageError(`--system and --ref go together; ${pairs}`);
  throw new UsageError(`nothing to find; ${pairs}`);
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
