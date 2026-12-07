import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';

import { deriveCandidates, type ImportProblem } from './candidates.ts';
import type { RepositoryOutcome } from './compile-result.ts';
import type { PortableSource, RepositoryHead } from './github-source.ts';
import { type IndexEntry, PORTABLE_INDEX_SCHEMA, type PortableIndex } from './index-schema.ts';
import { derivePackages } from './packages.ts';
import { buildFactsReader } from './source-tree.ts';
import type { TypeScriptModule } from './typescript-module.ts';

/**
 * Compiles the index of the given repositories: reads every head at once, reuses the existing entries of a repository
 * whose head is the recorded commit, and reads every other one from its tarball. A repository that cannot be read
 * keeps its existing entries and commit.
 */
export function compileIndex(input: CompileInput): CompileOutput {
  const { previous, repositories, source } = input;
  const previousCommits = new Map(previous?.repositories.map((entry) => [entry.repository, entry.commit]));
  const previousEntries = Map.groupBy(previous?.entries ?? [], (entry) => entry.source.repository);
  const heads = source.readHeads(repositories);
  const commits: PortableIndex['repositories'] = [];
  const entries: IndexEntry[] = [];
  const outcomes: RepositoryOutcome[] = [];
  const problems: ImportProblem[] = [];

  for (const repository of repositories) {
    const compiled = compileRepository(
      input,
      repository,
      heads[repository] ?? 'GitHub did not report the repository',
      previousCommits.get(repository),
      previousEntries.get(repository) ?? [],
    );
    entries.push(...compiled.entries);
    problems.push(...compiled.problems);
    outcomes.push(compiled.outcome);
    if (compiled.commit !== undefined) commits.push({ commit: compiled.commit, repository });
  }

  const registered = new Set(repositories);
  for (const [repository, commit] of previousCommits) {
    if (registered.has(repository)) continue;
    const { added, changed, removed } = diffEntries(previousEntries.get(repository) ?? [], []);
    outcomes.push({ added, changed, previousCommit: commit, removed, repository, status: 'removed' });
  }

  const content = {
    entries: entries.toSorted(compareEntries),
    repositories: commits.toSorted((a, b) => a.repository.localeCompare(b.repository)),
  };
  const isChanged =
    previous === undefined ||
    JSON.stringify(content) !== JSON.stringify({ entries: previous.entries, repositories: previous.repositories });
  const compiledAt = previous === undefined || isChanged ? input.now().toISOString() : previous.compiledAt;
  return {
    index: { schema: PORTABLE_INDEX_SCHEMA, compiledAt, repositories: content.repositories, entries: content.entries },
    isChanged,
    outcomes: outcomes.toSorted((a, b) => a.repository.localeCompare(b.repository)),
    problems,
  };
}

/** What `compileIndex` reads. */
export interface CompileInput {
  now: () => Date;
  /** The existing index, or `undefined` for a full compile. */
  previous: PortableIndex | undefined;
  /** The `owner/name` path of each registered repository, without duplicates. */
  repositories: readonly string[];
  source: PortableSource;
  ts: TypeScriptModule;
}

/** What `compileIndex` returns. */
export interface CompileOutput {
  index: PortableIndex;
  isChanged: boolean;
  outcomes: RepositoryOutcome[];
  problems: ImportProblem[];
}

/**
 * Parses an existing index, returning `undefined` for an index of another schema version or the reason that the text
 * is not an index.
 */
export function parsePortableIndex(text: string): PortableIndex | undefined | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return `is not valid JSON (${describeError(error)})`;
  }
  if (!isRecord(value)) return 'is not a JSON object';
  if (value['schema'] !== PORTABLE_INDEX_SCHEMA)
    return `has schema ${String(value['schema'])}, not ${PORTABLE_INDEX_SCHEMA}`;
  const { compiledAt, entries, repositories } = value;
  if (typeof compiledAt !== 'string' || !Array.isArray(repositories) || !Array.isArray(entries)) {
    return 'lacks compiledAt, repositories, or entries';
  }
  if (!repositories.every(isRepositoryCommit) || !entries.every(isIndexEntry)) {
    return 'contains a repository or an entry of an unexpected shape';
  }
  return { compiledAt, entries, repositories, schema: PORTABLE_INDEX_SCHEMA };
}

// region | Helpers

/** Builds the outcome of a repository that could not be read. */
function buildFailure(repository: string, previousCommit: string | undefined, reason: string): RepositoryOutcome {
  return {
    added: [],
    changed: [],
    ...(previousCommit !== undefined && { previousCommit }),
    reason,
    removed: [],
    repository,
    status: 'failed',
  };
}

/** Orders entries by repository, then path, then name, so that a change to one repository stays in one region. */
function compareEntries(a: IndexEntry, b: IndexEntry): number {
  return (
    a.source.repository.localeCompare(b.source.repository) ||
    a.source.path.localeCompare(b.source.path) ||
    a.name.localeCompare(b.name)
  );
}

/**
 * Compiles one repository: reuses its existing entries when its head is the recorded commit, reads it otherwise, and
 * keeps its existing entries and commit when it cannot be read.
 */
function compileRepository(
  input: CompileInput,
  repository: string,
  head: RepositoryHead | string,
  previousCommit: string | undefined,
  kept: readonly IndexEntry[],
): RepositoryCompile {
  if (typeof head === 'string')
    return keepPrevious(previousCommit, kept, buildFailure(repository, previousCommit, head));
  if (head.commit === previousCommit) {
    return keepPrevious(previousCommit, kept, {
      added: [],
      changed: [],
      commit: head.commit,
      removed: [],
      repository,
      status: 'unchanged',
    });
  }
  const read = readRepository(input, { commit: head.commit, repository, visibility: head.visibility });
  if (typeof read === 'string')
    return keepPrevious(previousCommit, kept, buildFailure(repository, previousCommit, read));
  return {
    commit: head.commit,
    entries: read.entries,
    outcome: {
      ...diffEntries(kept, read.entries),
      commit: head.commit,
      ...(previousCommit !== undefined && { previousCommit }),
      repository,
      status: previousCommit === undefined && kept.length === 0 ? 'added' : 'changed',
    },
    problems: read.problems,
  };
}

/** Names the entries added, removed, and changed between two lists, keyed by kind and path. */
function diffEntries(
  before: readonly IndexEntry[],
  after: readonly IndexEntry[],
): Pick<RepositoryOutcome, 'added' | 'changed' | 'removed'> {
  const beforeByKey = new Map(before.map((entry) => [toEntryKey(entry), entry]));
  const afterByKey = new Map(after.map((entry) => [toEntryKey(entry), entry]));
  const added = after.filter((entry) => !beforeByKey.has(toEntryKey(entry))).map((entry) => entry.name);
  const removed = before.filter((entry) => !afterByKey.has(toEntryKey(entry))).map((entry) => entry.name);
  const changed = after
    .filter((entry) => {
      const old = beforeByKey.get(toEntryKey(entry));
      return old !== undefined && JSON.stringify(withoutCommit(old)) !== JSON.stringify(withoutCommit(entry));
    })
    .map((entry) => entry.name);
  return { added, changed, removed };
}

/** Reports whether a value has the shape of an index entry, as far as a compile reads it. */
function isIndexEntry(value: unknown): value is IndexEntry {
  if (!isRecord(value) || (value['kind'] !== 'candidate' && value['kind'] !== 'package')) return false;
  const { name, source } = value;
  return (
    typeof name === 'string' &&
    isRecord(source) &&
    typeof source['repository'] === 'string' &&
    typeof source['path'] === 'string'
  );
}

/** Reports whether a value is a `{ repository, commit }` pair. */
function isRepositoryCommit(value: unknown): value is { commit: string; repository: string } {
  return isRecord(value) && typeof value['repository'] === 'string' && typeof value['commit'] === 'string';
}

/** Returns a repository's existing entries and commit with the outcome that keeps them. */
function keepPrevious(
  previousCommit: string | undefined,
  kept: readonly IndexEntry[],
  outcome: RepositoryOutcome,
): RepositoryCompile {
  return { commit: previousCommit, entries: kept, outcome, problems: [] };
}

/** Extracts a repository at a commit into a temporary directory and derives its entries, removing the directory. */
function readRepository(
  input: CompileInput,
  head: { commit: string; repository: string; visibility: string },
): string | { entries: IndexEntry[]; problems: ImportProblem[] } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thor-repo-portable-'));
  try {
    const failure = input.source.extractTree(head.repository, head.commit, dir);
    if (failure !== undefined) return failure;
    const readFacts = buildFactsReader(input.ts);
    const { candidates, problems } = deriveCandidates(input.ts, readFacts, dir, head);
    return { entries: [...candidates, ...derivePackages(readFacts, dir, head)], problems };
  } finally {
    fs.rmSync(dir, { force: true, recursive: true });
  }
}

/** What a compile records for one repository: its commit and entries in the index, its outcome, and its problems. */
interface RepositoryCompile {
  commit: string | undefined;
  entries: readonly IndexEntry[];
  outcome: RepositoryOutcome;
  problems: ImportProblem[];
}

/** Returns the key that identifies an entry across compiles: its kind and its path. */
function toEntryKey(entry: IndexEntry): string {
  return `${entry.kind}:${entry.source.path}`;
}

/** Returns an entry without its commit, which changes on every read and does not make the entry differ. */
function withoutCommit(entry: IndexEntry): unknown {
  return { ...entry, source: { ...entry.source, commit: '' } };
}

// endregion | Helpers
