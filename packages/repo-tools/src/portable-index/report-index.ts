import { normalizeName } from './export-names.ts';
import type { CandidateRecord, IndexEntry, PackageRecord } from './index-schema.ts';
import type { DuplicateRef, ReportEntryRef, ReportResult } from './report-result.ts';
import { formatLocation } from './search-index.ts';

/** The sections of a report in the order in which it prints them. */
export const REPORT_SECTIONS: readonly ReportSection[] = ['duplicates', 'missingDescriptions', 'outsideImports'];

/**
 * Builds the selected lists of a report from the index's entries: candidates that duplicate each other or a published
 * package, value exports without a description, and candidates that import code outside `portable/`.
 */
export function reportIndex(entries: readonly IndexEntry[], sections: ReadonlySet<ReportSection>): ReportResult {
  const candidates = entries.filter((entry) => entry.kind === 'candidate').toSorted(compareEntries);
  const packages = entries.filter((entry) => entry.kind === 'package');
  return {
    ...(sections.has('duplicates') && {
      duplicates: findCandidateDuplicates(candidates),
      packageDuplicates: findPackageDuplicates(candidates, packages),
    }),
    ...(sections.has('missingDescriptions') && { missingDescriptions: findMissingDescriptions(entries) }),
    ...(sections.has('outsideImports') && { outsideImports: findOutsideImports(candidates) }),
  };
}

/** A part of the report that a flag selects; `duplicates` selects both duplicate lists. */
export type ReportSection = 'duplicates' | 'missingDescriptions' | 'outsideImports';

// region | Helpers

/** Builds the reference to a candidate that shares a name, with its own spelling of the name. */
function buildDuplicateRef(candidate: CandidateRecord, exportName: string): DuplicateRef {
  return { ...buildRef(candidate), exportName };
}

/** Builds the reference to an entry. */
function buildRef(entry: IndexEntry): ReportEntryRef {
  return { kind: entry.kind, location: formatLocation(entry), name: entry.name, repository: entry.source.repository };
}

/** Orders entries by repository, then by location. */
function compareEntries(a: IndexEntry, b: IndexEntry): number {
  return a.source.repository.localeCompare(b.source.repository) || formatLocation(a).localeCompare(formatLocation(b));
}

/** Lists the normalized export names that candidates of two or more packages or repositories share. */
function findCandidateDuplicates(candidates: readonly CandidateRecord[]): NonNullable<ReportResult['duplicates']> {
  const groups = new Map<string, Array<{ candidate: CandidateRecord; exportName: string }>>();
  for (const candidate of candidates) {
    for (const [key, exportName] of readValueNames(candidate)) {
      const group = groups.get(key) ?? [];
      group.push({ candidate, exportName });
      groups.set(key, group);
    }
  }
  return [...groups]
    .filter(([, group]) => new Set(group.map(({ candidate }) => formatOwner(candidate))).size > 1)
    .map(([name, group]) => ({
      candidates: group.map(({ candidate, exportName }) => buildDuplicateRef(candidate, exportName)),
      name,
    }))
    .toSorted((a, b) => a.name.localeCompare(b.name));
}

/** Lists the value exports without a description of every entry that has one. */
function findMissingDescriptions(entries: readonly IndexEntry[]): NonNullable<ReportResult['missingDescriptions']> {
  return entries.toSorted(compareEntries).flatMap((entry) => {
    const names = entry.exports
      .filter((fact) => fact.kind !== 'type' && fact.description === undefined)
      .map((fact) => fact.name);
    return names.length === 0 ? [] : [{ entry: buildRef(entry), exports: names }];
  });
}

/** Lists the candidates that import code of their repository outside `portable/`. */
function findOutsideImports(candidates: readonly CandidateRecord[]): NonNullable<ReportResult['outsideImports']> {
  return candidates
    .filter((candidate) => candidate.constraints.repoImports.length > 0)
    .map((candidate) => ({ candidate: buildRef(candidate), imports: candidate.constraints.repoImports }));
}

/**
 * Lists each candidate's export names that a published package also exports, leaving out the candidate's own package,
 * whose entry point re-exports the unit.
 */
function findPackageDuplicates(
  candidates: readonly CandidateRecord[],
  packages: readonly PackageRecord[],
): NonNullable<ReportResult['packageDuplicates']> {
  const providers = new Map<string, PackageRecord[]>();
  for (const entry of packages) {
    for (const key of readValueNames(entry).keys()) providers.set(key, [...(providers.get(key) ?? []), entry]);
  }
  return candidates.flatMap((candidate) =>
    [...readValueNames(candidate)]
      .toSorted(([a], [b]) => a.localeCompare(b))
      .flatMap(([name, exportName]) => {
        const others = (providers.get(name) ?? []).filter((entry) => !isOwnPackage(candidate, entry));
        if (others.length === 0) return [];
        return [
          {
            candidate: buildDuplicateRef(candidate, exportName),
            name,
            packages: others.toSorted(compareEntries).map((entry) => buildRef(entry)),
          },
        ];
      }),
  );
}

/** Formats the package or repository that owns a candidate; candidates with one owner are not duplicates. */
function formatOwner(candidate: CandidateRecord): string {
  return `${candidate.source.repository}\u0000${candidate.source.package ?? ''}`;
}

/** Reports whether a package is the one that contains the candidate. */
function isOwnPackage(candidate: CandidateRecord, entry: PackageRecord): boolean {
  return candidate.source.repository === entry.source.repository && candidate.source.package === entry.name;
}

/**
 * Maps the normalized name of each value export of an entry, apart from `default`, which every default export shares,
 * to the first export that spells it.
 */
function readValueNames(entry: IndexEntry): Map<string, string> {
  const names = new Map<string, string>();
  for (const fact of entry.exports) {
    if (fact.kind === 'type' || fact.name === 'default') continue;
    const key = normalizeName(fact.name);
    if (!names.has(key)) names.set(key, fact.name);
  }
  return names;
}

// endregion | Helpers
