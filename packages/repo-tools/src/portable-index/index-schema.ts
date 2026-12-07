import type { ExportFact } from './read-exports.ts';

/** A top-level entry of a `src/portable/` directory: a file, or a directory with everything beneath it. */
export interface CandidateRecord {
  constraints: {
    directive: 'use client' | 'use server' | null;
    /** Imports of code in the repository outside `portable/`, which an extraction must rewrite. */
    repoImports: Array<{ isTypeOnly: boolean; specifier: string }>;
    styling: 'tailwind' | null;
  };
  dependencies: string[];
  description?: string;
  exports: ExportFact[];
  kind: 'candidate';
  lines: number;
  name: string;
  peerDependencies: string[];
  /** The other units of the same `portable/` directory that this one imports. */
  requires: string[];
  runtime: Runtime;
  source: {
    commit: string;
    package?: string;
    /** The unit's file or directory, relative to the repository root. */
    path: string;
    repository: string;
    visibility: string;
  };
  tests: number;
}

/** One record of the index. */
export type IndexEntry = CandidateRecord | PackageRecord;

/** A workspace package that a registered repository publishes. */
export interface PackageRecord {
  bin: string[];
  dependencies: string[];
  description?: string;
  exports: ExportFact[];
  kind: 'package';
  name: string;
  peerDependencies: string[];
  runtime: Runtime;
  source: {
    commit: string;
    /** The package's directory, relative to the repository root. */
    path: string;
    repository: string;
    visibility: string;
  };
  version: string;
}

/** The index file that `thor-repo portable compile` writes. */
export interface PortableIndex {
  compiledAt: string;
  entries: IndexEntry[];
  /** The commit at which each repository was read, which the next compile compares with the remote's head. */
  repositories: Array<{ commit: string; repository: string }>;
  schema: typeof PORTABLE_INDEX_SCHEMA;
}

/** The version of the index's shape; a compile treats an index of another version as absent. */
export const PORTABLE_INDEX_SCHEMA = 1;

/** The environments in which code runs, from the most specific to the least. */
export const RUNTIMES = ['react-native', 'react', 'node', 'browser', 'universal'] as const;

/** The environment in which a unit or a package runs. */
export type Runtime = (typeof RUNTIMES)[number];
