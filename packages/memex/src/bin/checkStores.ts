import fs from 'node:fs';
import path from 'node:path';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';

import type { Finding } from '../model/types.ts';
import { readGitIndex } from '../sources/readGitIndex.ts';
import { readGitTree } from '../sources/readGitTree.ts';
import { openStores } from '../store/openStores.ts';
import { MANIFEST_PATH } from '../store/readManifest.ts';
import type { StoreSet, StoreSource } from '../store/StoreSet.ts';

/** What `memex check` validates: the stores' directories, and the files of each that it reads. */
export interface CheckOptions {
  /** The directories of the stores, relative to `cwd`; empty for the store that contains `cwd`. */
  readonly paths: readonly string[];
  readonly cwd: string;
  /** Reads each store from the git index rather than the working tree. */
  readonly staged: boolean;
  /** Reads each store from this commit rather than the working tree. */
  readonly tree: string | undefined;
}

/** A finding, with the root of its store as `memex check` displays it: relative to the working directory. */
export interface CheckedFinding extends Finding {
  readonly store?: string;
}

/** The outcome of `memex check`: the stores' findings, or the reason that the stores could not be opened. */
export type CheckResult =
  | {
      readonly kind: 'checked';
      /** The roots of the checked stores, relative to the working directory. */
      readonly stores: readonly string[];
      readonly findings: readonly CheckedFinding[];
      readonly errors: number;
      readonly warnings: number;
    }
  | { readonly kind: 'unopenable'; readonly message: string };

/**
 * Validates the stores that the options name, together, so that references resolve across them. Throws a
 * `UsageError` for a path that does not name a store's directory, and returns `unopenable` when a store's files
 * cannot be read as a store.
 */
export async function checkStores(options: CheckOptions): Promise<CheckResult> {
  if (options.staged && options.tree !== undefined) {
    throw new UsageError('--staged and --tree cannot be combined; pass one of them');
  }
  const cwd = fs.realpathSync(options.cwd);
  const roots = resolveRoots(options.paths, cwd);
  let stores: StoreSet;
  try {
    stores = await openStores(roots.map((root) => selectSource(root, options)));
  } catch (error) {
    return { kind: 'unopenable', message: describeError(error) };
  }
  const displayRoots = new Map(stores.stores.map((store) => [store.manifest.id, displayRoot(cwd, store.root)]));
  const findings = (await stores.validate()).map((finding) => withStore(finding, displayRoots));
  return {
    kind: 'checked',
    stores: roots.map((root) => displayRoot(cwd, root)),
    findings,
    errors: findings.filter((finding) => finding.severity === 'error').length,
    warnings: findings.filter((finding) => finding.severity === 'warning').length,
  };
}

// region | Helpers

/** Returns a store's root relative to the working directory, or `.` when the two are the same. */
function displayRoot(cwd: string, root: string): string {
  return path.relative(cwd, root) || '.';
}

/** Returns the nearest directory, from `cwd` upward, that contains a store's manifest. */
function findContainingStore(cwd: string): string {
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, MANIFEST_PATH))) return dir;
    if (path.dirname(dir) === dir) break;
  }
  throw new UsageError(
    `neither ${cwd} nor any directory above it contains ${MANIFEST_PATH}; run memex check inside a store, or pass a store's directory`,
  );
}

/** Returns the real path of the store directory that a path operand names, or throws a `UsageError`. */
function resolveRoot(operand: string, cwd: string): string {
  const dir = path.resolve(cwd, operand);
  if (!fs.existsSync(dir)) throw new UsageError(`${operand}: no such directory`);
  if (!fs.statSync(dir).isDirectory()) throw new UsageError(`${operand} is not a directory; pass a store's directory`);
  if (!fs.existsSync(path.join(dir, MANIFEST_PATH))) {
    throw new UsageError(`${operand} does not contain ${MANIFEST_PATH}; pass a store's directory`);
  }
  return fs.realpathSync(dir);
}

/** Returns the distinct real paths of the stores to check, in the order in which the operands name them. */
function resolveRoots(operands: readonly string[], cwd: string): string[] {
  if (operands.length === 0) return [findContainingStore(cwd)];
  return [...new Set(operands.map((operand) => resolveRoot(operand, cwd)))];
}

/** Returns the source from which a store's files are read: its directory, the git index, or a commit. */
function selectSource(root: string, options: CheckOptions): StoreSource {
  if (options.staged) return readGitIndex(root);
  if (options.tree !== undefined) return readGitTree(root, options.tree);
  return root;
}

/** Returns the finding with the displayed root of the store that it names, when it names one. */
function withStore(finding: Finding, displayRoots: ReadonlyMap<string, string>): CheckedFinding {
  const store = finding.storeId === undefined ? undefined : displayRoots.get(finding.storeId);
  return store === undefined ? finding : { ...finding, store };
}

// endregion | Helpers
