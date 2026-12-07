import {
  type CandidateRecord,
  type IndexEntry,
  type PackageRecord,
  PORTABLE_INDEX_SCHEMA,
  type PortableIndex,
} from '../portable-index/index-schema.ts';
import type { ExportFact } from '../portable-index/read-exports.ts';

/** Builds a candidate record whose unspecified fields are empty, sourced from `owner/app` at a fixed commit. */
export function buildCandidate(
  fields: Pick<CandidateRecord, 'name'> & Partial<Omit<CandidateRecord, 'kind' | 'source'>> & { repository?: string },
): CandidateRecord {
  const { repository = 'owner/app', ...rest } = fields;
  return {
    constraints: { directive: null, repoImports: [], styling: null },
    dependencies: [],
    exports: [],
    lines: 10,
    peerDependencies: [],
    requires: [],
    runtime: 'universal',
    tests: 0,
    ...rest,
    kind: 'candidate',
    source: { commit: 'c'.repeat(40), path: `src/portable/${fields.name}.ts`, repository, visibility: 'private' },
  };
}

/** Builds a function export with a description. */
export function buildExport(name: string, description: string, kind: ExportFact['kind'] = 'function'): ExportFact {
  return { description, kind, name };
}

/** Wraps entries in an index of the current schema. */
export function buildIndex(entries: IndexEntry[]): PortableIndex {
  return { compiledAt: '2026-12-07T00:00:00.000Z', entries, repositories: [], schema: PORTABLE_INDEX_SCHEMA };
}

/** Builds a package record whose unspecified fields are empty, sourced from `owner/toolbelt`. */
export function buildPackage(
  fields: Pick<PackageRecord, 'name'> & Partial<Omit<PackageRecord, 'kind' | 'source'>>,
): PackageRecord {
  return {
    bin: [],
    dependencies: [],
    exports: [],
    peerDependencies: [],
    runtime: 'universal',
    version: '1.0.0',
    ...fields,
    kind: 'package',
    source: {
      commit: 'p'.repeat(40),
      path: `packages/${fields.name.replace(/^@[^/]+\//, '')}`,
      repository: 'owner/toolbelt',
      visibility: 'public',
    },
  };
}

/** A small index of packages and candidates across runtimes, for search and show tests. */
export const SAMPLE_ENTRIES: IndexEntry[] = [
  buildPackage({
    name: '@williamthorsen/toolbelt.objects',
    version: '5.0.0',
    description: 'Utilities for plain objects',
    exports: [
      buildExport('isRecord', 'Reports whether a value is a plain object record'),
      buildExport('pickKeys', 'Returns a copy containing only the given keys'),
      buildExport('Dictionary', 'A record keyed by strings', 'type'),
    ],
  }),
  buildPackage({
    name: '@williamthorsen/toolbelt.errors',
    version: '2.1.0',
    description: 'Error helpers',
    exports: [
      buildExport('toError', 'Converts an unknown thrown value to an Error'),
      buildExport('describeError', 'Returns the message of an error'),
    ],
  }),
  buildCandidate({
    name: 'downloadTextFile',
    repository: 'owner/web',
    runtime: 'browser',
    description: 'Triggers a browser download of a text file',
    exports: [buildExport('downloadTextFile', 'Triggers a browser download of a text file')],
  }),
  buildCandidate({
    name: 'parseArgs',
    repository: 'owner/cli',
    runtime: 'node',
    description: 'Parses command-line arguments',
    exports: [buildExport('parseArgs', 'Parses command-line arguments into flags and operands')],
  }),
  buildCandidate({
    name: 'isRecord',
    repository: 'owner/web',
    description: 'Reports whether a value is a record',
    exports: [buildExport('isRecord', 'Reports whether a value is a record')],
  }),
];
