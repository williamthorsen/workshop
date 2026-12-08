import type { IndexEntry } from './index-schema.ts';

/** A candidate that shares a normalized export name with another entry, with the export as it spells the name. */
export interface DuplicateRef extends ReportEntryRef {
  exportName: string;
}

/** An entry of the index, named as a report names it. */
export interface ReportEntryRef {
  kind: IndexEntry['kind'];
  /** `name@version` for a package; `repository:path@commit` for a candidate. */
  location: string;
  name: string;
  repository: string;
}

/**
 * The result that `portable report --json` prints. It contains only the lists that the flags select, each `[]` when
 * nothing was found.
 */
export interface ReportResult {
  /** Normalized export names that candidates of more than one package or repository share. */
  duplicates?: Array<{ candidates: DuplicateRef[]; name: string }>;
  /** Value exports without a doc description, per entry. */
  missingDescriptions?: Array<{ entry: ReportEntryRef; exports: string[] }>;
  /** Candidates that import code in their repository outside their `portable/` directory. */
  outsideImports?: Array<{ candidate: ReportEntryRef; imports: Array<{ isTypeOnly: boolean; specifier: string }> }>;
  /** Candidates that export a name that a published package, other than their own, also exports. */
  packageDuplicates?: Array<{ candidate: DuplicateRef; name: string; packages: ReportEntryRef[] }>;
}
