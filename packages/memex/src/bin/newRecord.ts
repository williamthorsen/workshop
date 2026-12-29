import fs from 'node:fs';
import path from 'node:path';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import type { NewRecord } from '../model/types.ts';
import { parseRecordFile } from '../records/parseRecordFile.ts';
import { createRecord } from '../write/createRecord.ts';
import type { CheckedFinding } from './checkStores.ts';
import { findContainingStore } from './findStore.ts';

/**
 * The input from which `memex record create` reads the record's fields and body: a file, or text already read from
 * stdin.
 */
export type NewRecordSource =
  { readonly kind: 'file'; readonly path: string } | { readonly kind: 'stdin'; readonly text: string };

/** What `memex record create` creates: the record type, the input, and the flags that override or place the record. */
export interface NewRecordOptions {
  readonly recordType: string;
  readonly cwd: string;
  readonly from: NewRecordSource | undefined;
  readonly title: string | undefined;
  readonly kind: string | undefined;
  /** The record's folder under `records/`. */
  readonly dir: string | undefined;
  readonly slug: string | undefined;
}

/**
 * The outcome of `memex record create`: the new record's file and id, or the findings that prevented the write. `store`
 * is the store's root relative to the working directory, and each finding names it, as `memex store check` displays
 * findings.
 */
export type NewRecordResult =
  | {
      readonly kind: 'created';
      readonly store: string;
      /** The new file, relative to the working directory. */
      readonly path: string;
      readonly id: string;
      readonly warnings: readonly CheckedFinding[];
    }
  | { readonly kind: 'refused'; readonly store: string; readonly findings: readonly CheckedFinding[] };

/**
 * Creates a record in the store that contains the working directory. Throws a `UsageError` when the working directory
 * is not inside a store, when the input cannot be read as a record file, or when it states another record type.
 */
export async function newRecord(options: NewRecordOptions): Promise<NewRecordResult> {
  const cwd = fs.realpathSync(options.cwd);
  const root = findContainingStore(cwd, 'run memex record create inside a store');
  const store = path.relative(cwd, root) || '.';
  const result = await createRecord(root, buildInput(options, cwd));
  if (!result.ok)
    return { kind: 'refused', store, findings: result.findings.map((finding) => ({ ...finding, store })) };
  return {
    kind: 'created',
    store,
    path: path.relative(cwd, path.join(root, result.record.path)),
    id: result.record.id,
    warnings: result.warnings.map((finding) => ({ ...finding, store })),
  };
}

// region | Helpers

/** Returns the record to create: the input's fields under the operand's record type and the flags' overrides. */
function buildInput(options: NewRecordOptions, cwd: string): NewRecord {
  const parsed = options.from === undefined ? { fields: {}, body: '' } : readSource(options.from, cwd);
  const stated = parsed.fields['record-type'];
  if (stated !== undefined && stated !== options.recordType) {
    const shown = typeof stated === 'string' ? stated : JSON.stringify(stated);
    const source = describeSource(options.from);
    throw new UsageError(`--from ${source} states record-type ${shown}, but the operand is ${options.recordType}`);
  }
  const fields: Record<string, unknown> = { 'record-type': options.recordType, ...parsed.fields };
  if (options.title !== undefined) fields['title'] = options.title;
  if (options.kind !== undefined) fields['kind'] = options.kind;
  return {
    fields,
    ...(parsed.body !== '' && { body: parsed.body }),
    ...(options.dir !== undefined && { directory: options.dir }),
    ...(options.slug !== undefined && { slug: options.slug }),
  };
}

/** Names the input as a message shows it: the file as given, or `stdin`. */
function describeSource(source: NewRecordSource | undefined): string {
  return source?.kind === 'file' ? source.path : 'stdin';
}

/** Returns whether an error is a system error with the given code. */
function isErrnoCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code;
}

/** Returns a file's text, or throws a `UsageError` when the file cannot be read. */
function readFile(file: string, label: string): string {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (error) {
    if (isErrnoCode(error, 'ENOENT')) throw new UsageError(`--from ${label}: no such file`);
    if (isErrnoCode(error, 'EISDIR')) throw new UsageError(`--from ${label} is a directory; pass a file`);
    throw error;
  }
}

/** Reads the input's fields and body, or throws a `UsageError` that names the input. */
function readSource(source: NewRecordSource, cwd: string): { fields: Record<string, unknown>; body: string } {
  const label = describeSource(source);
  const text = source.kind === 'stdin' ? source.text : readFile(path.resolve(cwd, source.path), label);
  const parsed = parseRecordFile(text);
  if (!parsed.ok) throw new UsageError(`--from ${label}: ${parsed.message}`);
  return { fields: parsed.fields, body: parsed.body };
}

// endregion | Helpers
