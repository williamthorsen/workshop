import type { Finding } from '../model/types.ts';
import type { LoadedStore } from '../store/LoadedStore.ts';
import type { RecordEntry } from '../store/store-files.ts';

/** Reports each id that more than one record of the given stores declares. */
export function checkDuplicateIds(stores: readonly LoadedStore[]): Finding[] {
  const groups = groupBy(
    stores.flatMap((store) => store.entries),
    (entry) => entry.record.id,
  );
  return [...groups].flatMap(([id, entries]) =>
    entries.length < 2
      ? []
      : entries.map((entry) => ({
          code: 'duplicate-id',
          severity: 'error' as const,
          path: entry.record.path,
          storeId: entry.record.storeId,
          recordId: id,
          field: 'id',
          message: `The id ${id} is also declared by ${describeOthers(entry, entries)}.`,
        })),
  );
}

/** Reports each identifier that two entities of one store share. */
export function checkDuplicateIdentifiers(store: LoadedStore): Finding[] {
  const pairs = store.entries
    .filter((entry) => entry.record.fields['record-type'] === 'entity')
    .flatMap((entry) => readIdentifiers(entry).map((identifier) => ({ entry, identifier })));
  const groups = groupBy(pairs, (pair) => pair.identifier);
  return [...groups].flatMap(([identifier, members]) => {
    const entries = [...new Set(members.map((member) => member.entry))];
    return entries.length < 2
      ? []
      : entries.map((entry) => ({
          code: 'duplicate-identifier',
          severity: 'warning' as const,
          path: entry.record.path,
          recordId: entry.record.id,
          field: 'identifiers',
          message: `The identifier ${identifier} is also held by ${describeOthers(entry, entries)}.`,
        }));
  });
}

/** Reports each slug that two records of one type and kind in a store share. */
export function checkDuplicateSlugs(store: LoadedStore): Finding[] {
  const withSlugs = store.entries.filter((entry) => entry.filename.slug !== undefined);
  const groups = groupBy(withSlugs, (entry) =>
    [readText(entry.record.fields['record-type']), readText(entry.record.fields['kind']), entry.filename.slug].join(
      '\0',
    ),
  );
  return groups
    .values()
    .toArray()
    .flatMap((entries) =>
      entries.length < 2
        ? []
        : entries.map((entry) => ({
            code: 'duplicate-slug',
            severity: 'warning' as const,
            path: entry.record.path,
            recordId: entry.record.id,
            message: `The slug ${String(entry.filename.slug)} is also used by ${describeOthers(entry, entries)}, so a bare slug cannot resolve.`,
          })),
    );
}

// region | Helpers

function describeOthers(entry: RecordEntry, entries: readonly RecordEntry[]): string {
  return entries
    .filter((other) => other !== entry)
    .map((other) => `${other.record.storeId}:${other.record.path}`)
    .join(', ');
}

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  return groups;
}

function readIdentifiers(entry: RecordEntry): string[] {
  const identifiers = entry.record.fields['identifiers'];
  if (!Array.isArray(identifiers)) return [];
  return identifiers
    .map((item: unknown) => {
      if (typeof item !== 'object' || item === null) return undefined;
      const scheme: unknown = 'scheme' in item ? item.scheme : undefined;
      const value: unknown = 'value' in item ? item.value : undefined;
      return typeof scheme === 'string' && typeof value === 'string' ? `${scheme}:${value}` : undefined;
    })
    .filter((identifier) => identifier !== undefined);
}

function readText(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

// endregion | Helpers
