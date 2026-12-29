import fs from 'node:fs';
import path from 'node:path';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { stringify } from 'yaml';

import type { RecordTypeSettings } from '../model/types.ts';
import { SUPPORTED_SPEC_VERSIONS } from '../schemas/coreSchemas.ts';
import { MANIFEST_PATH, readManifest } from '../store/readManifest.ts';
import type { CheckedFinding } from './checkStores.ts';

/**
 * The record types that a new store declares unless `--types` names others, in the order in which the format added
 * them.
 */
const DEFAULT_RECORD_TYPES: readonly string[] = ['entity', 'event', 'document', 'assertion', 'task'];

/** What `memex store init` writes: the store's directory and the flags that set or override the manifest's fields. */
export interface InitStoreOptions {
  readonly cwd: string;
  /** The store's directory, relative to `cwd`; the working directory when undefined. */
  readonly path: string | undefined;
  readonly id: string | undefined;
  readonly title: string | undefined;
  readonly scope: string | undefined;
  readonly visibility: string | undefined;
  /** A comma-separated list of record types. */
  readonly types: string | undefined;
}

/**
 * The outcome of `memex store init`: the written manifest and its file, relative to the working directory, or the
 * findings that prevented the write, each attributed to the store's directory as `memex store check` displays findings.
 */
export type InitStoreResult =
  | { readonly kind: 'created'; readonly path: string; readonly manifest: Record<string, unknown> }
  | { readonly kind: 'refused'; readonly findings: readonly CheckedFinding[] };

/**
 * Writes a new store's `store.yaml` when the manifest has no error. Throws a `UsageError` when the directory does not
 * exist, already contains a manifest, or when `--title` or `--scope` is missing, and when `--id` is missing and the
 * directory's name is not a valid id.
 */
export function initStore(options: InitStoreOptions): InitStoreResult {
  const cwd = fs.realpathSync(options.cwd);
  const root = resolveDirectory(cwd, options.path);
  const store = path.relative(cwd, root) || '.';
  const file = path.join(root, MANIFEST_PATH);
  const shown = path.relative(cwd, file);
  if (fs.existsSync(file)) throw new UsageError(`${shown} already exists; memex store init does not change a store`);
  if (options.title === undefined) throw new UsageError("pass --title, the store's human-readable name");
  if (options.scope === undefined) throw new UsageError('pass --scope, what belongs in the store in one sentence');

  const directoryName = path.basename(root);
  const manifest = buildManifest(options, directoryName);
  const text = stringify(manifest);
  const { findings } = readManifest(text, String(manifest['id']));
  if (options.id === undefined && findings.some((finding) => finding.message.startsWith('/id '))) {
    throw new UsageError(`the directory's name, ${directoryName}, is not a valid store id; pass --id`);
  }
  const errors = findings.filter((finding) => finding.severity === 'error');
  if (errors.length > 0) return { kind: 'refused', findings: findings.map((finding) => ({ ...finding, store })) };

  try {
    fs.writeFileSync(file, text, { flag: 'wx' });
  } catch (error) {
    if (isErrnoCode(error, 'EEXIST'))
      throw new UsageError(`${shown} already exists; memex store init does not change a store`);
    throw error;
  }
  return { kind: 'created', path: shown, manifest };
}

// region | Helpers

/** Returns the manifest that the defaults and the flags describe, with its keys in the order of the design. */
function buildManifest(options: InitStoreOptions, directoryName: string): Record<string, unknown> {
  const types = options.types === undefined ? DEFAULT_RECORD_TYPES : parseTypes(options.types);
  const recordTypes: Record<string, RecordTypeSettings> = Object.fromEntries(types.map((type) => [type, {}]));
  return {
    'spec-version': Math.max(...SUPPORTED_SPEC_VERSIONS),
    id: options.id ?? directoryName,
    title: options.title,
    scope: options.scope,
    visibility: options.visibility ?? 'private',
    'record-types': recordTypes,
  };
}

/** Returns whether an error is a system error with the given code. */
function isErrnoCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

/** Returns the record types of a comma-separated list, trimmed, without empty entries or duplicates. */
function parseTypes(list: string): string[] {
  const types = list.split(',').map((type) => type.trim());
  return [...new Set(types.filter((type) => type !== ''))];
}

/** Returns the real path of the store's directory, or throws a `UsageError` when it is not a directory. */
function resolveDirectory(cwd: string, operand: string | undefined): string {
  const directory = path.resolve(cwd, operand ?? '.');
  let stats: fs.Stats;
  try {
    stats = fs.statSync(directory);
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT'))
      throw new UsageError(`${operand ?? '.'}: no such directory; memex store init does not create one`);
    throw error;
  }
  if (!stats.isDirectory()) throw new UsageError(`${operand ?? '.'} is not a directory`);
  return fs.realpathSync(directory);
}

// endregion | Helpers
