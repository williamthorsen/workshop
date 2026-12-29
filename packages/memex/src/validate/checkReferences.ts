import type { Finding, StoreVisibility } from '../model/types.ts';
import type { ReferenceOccurrence } from '../store/collectReferences.ts';
import type { LoadedStore } from '../store/LoadedStore.ts';
import type { RecordEntry } from '../store/store-files.ts';

/** A record that a reference resolved to, with the visibility and id of the store that contains it. */
export interface ResolvedEntry {
  readonly entry: RecordEntry;
  readonly storeId: string;
  readonly visibility: StoreVisibility;
}

/**
 * Finds a record by its ULID among the stores that a check can see. `unseen` states that the target may be in a store
 * that the check cannot see, so that its absence is a warning rather than an error.
 */
export type ResolveEntry = (ulid: string) => ResolvedEntry | 'unseen' | undefined;

const VISIBILITY_ORDER: readonly StoreVisibility[] = ['private', 'shared', 'public'];

/**
 * Reports each reference of a store's records that is a bare slug, that does not resolve among the opened stores,
 * whose target has another type or kind than its field requires, whose slug differs from the target's filename, or
 * that points into a less widely shared store.
 */
export function checkReferences(store: LoadedStore, resolve: ResolveEntry): Finding[] {
  return store.entries.flatMap((entry) => checkEntryReferences(store.manifest.visibility, entry, resolve));
}

/** Reports the reference findings of one record of a store with the given visibility. */
export function checkEntryReferences(
  visibility: StoreVisibility,
  entry: RecordEntry,
  resolve: ResolveEntry,
): Finding[] {
  return entry.occurrences.flatMap((occurrence) => checkOccurrence(visibility, entry, occurrence, resolve));
}

// region | Helpers

function checkOccurrence(
  visibility: StoreVisibility,
  entry: RecordEntry,
  occurrence: ReferenceOccurrence,
  resolve: ResolveEntry,
): Finding[] {
  const { parsed } = occurrence;
  const base = {
    path: entry.record.path,
    recordId: entry.record.id,
    ...(occurrence.field !== undefined && { field: occurrence.field }),
  };
  const where = occurrence.link === undefined ? `in ${String(occurrence.field)}` : `on line ${occurrence.link.line}`;
  if (parsed === undefined) {
    // An annotated frontmatter value that is not a reference is a schema violation, which the schema check reports.
    if (occurrence.link === undefined) return [];
    const message = `The link [[${occurrence.link.raw}]] ${where} does not name a record as <slug>--<ulid>.`;
    return [{ ...base, code: 'unresolved-reference', severity: 'error', message }];
  }
  if (parsed.form === 'bare-slug') {
    const message = `The bare slug ${parsed.slug} ${where} must be resolved to <slug>--<ulid>, as memex store fix does.`;
    return [{ ...base, code: 'unresolved-slug', severity: 'error', message }];
  }
  const resolved = resolve(parsed.ulid);
  if (resolved === 'unseen') {
    const message = `The reference ${occurrence.raw} ${where} is not in this store, and the other stores are not open.`;
    return [{ ...base, code: 'unresolved-reference', severity: 'warning', message }];
  }
  if (resolved === undefined) {
    const message = `The reference ${occurrence.raw} ${where} does not resolve in the opened stores.`;
    return [{ ...base, code: 'unresolved-reference', severity: 'error', message }];
  }
  const findings: Finding[] = [];
  const targetFields = resolved.entry.record.fields;
  const { recordType, kind } = occurrence.target;
  if (
    (recordType !== undefined && targetFields['record-type'] !== recordType) ||
    (kind !== undefined && targetFields['kind'] !== kind)
  ) {
    findings.push({
      ...base,
      code: 'reference-type-mismatch',
      severity: 'error',
      message: `The reference ${occurrence.raw} ${where} must name a ${[recordType, kind].filter(Boolean).join(' ')}.`,
    });
  }
  if (parsed.slug !== resolved.entry.filename.slug) {
    const expected = resolved.entry.filename.slug ?? '(none)';
    findings.push({
      ...base,
      code: 'stale-reference-label',
      severity: 'warning',
      message: `The reference ${occurrence.raw} ${where} does not match the target's slug ${expected}.`,
    });
  }
  if (rank(resolved.visibility) < rank(visibility)) {
    findings.push({
      ...base,
      code: 'reference-to-less-shared-store',
      severity: 'error',
      message: `The reference ${occurrence.raw} ${where} points into the ${resolved.visibility} store ${resolved.storeId}.`,
    });
  }
  return findings;
}

function rank(visibility: StoreVisibility): number {
  return VISIBILITY_ORDER.indexOf(visibility);
}

// endregion | Helpers
