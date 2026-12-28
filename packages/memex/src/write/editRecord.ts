import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { type Document, isMap, isScalar, isSeq, type Node } from 'yaml';

import type { Finding, MemexRecord } from '../model/types.ts';
import { parseRecordFile } from '../records/parseRecordFile.ts';
import { hashContent, type RecordEntry } from '../store/store-files.ts';
import { checkCandidate } from './checkCandidate.ts';
import type { FrontmatterEdit } from './rewriteBareSlugs.ts';
import type { WriteContext } from './write-context.ts';

/** A replacement of the body's text from `start` up to `end`, offsets that `parseBodyLinks` reports. */
export interface BodyEdit {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** The edits that `editRecord` makes: values set at JSON Pointers in the frontmatter, and spans of the body. */
export interface RecordEdits {
  readonly fields: readonly FrontmatterEdit[];
  readonly body: readonly BodyEdit[];
  /** Checks the edited record without writing it. */
  readonly dryRun?: boolean;
}

/** The outcome of `editRecord`: the edited record and the edits that it could not make in place, or its refusal. */
export type EditResult =
  | { readonly ok: false; readonly findings: Finding[] }
  | {
      readonly ok: true;
      readonly record: MemexRecord;
      /**
       * The frontmatter edits that it did not make: one whose pointer does not reach a plain or quoted scalar, such as
       * one reached through an alias, or whose value would need quoting or escaping.
       */
      readonly unapplied: FrontmatterEdit[];
      readonly written: boolean;
    };

/** A value that a plain or quoted YAML scalar holds as written, which every reference is. */
const SAFE_VALUE = /^[\w.-]+$/;

/**
 * Edits a record in place by replacing the text of each edited value and body span in the file, so that every other
 * byte stays as it was. It reads the file again at write time and refuses the edit with a `conflict` finding when the
 * file differs from the entry's `version`. It also refuses the edit when the edited record has an error, by code and
 * field, that the record did not have before, so that a record with an unrelated error can still be edited.
 */
export async function editRecord(
  context: WriteContext,
  existing: RecordEntry,
  edits: RecordEdits,
): Promise<EditResult> {
  const file = existing.record.path;
  const current = await context.files.readFile(file);
  const base = { path: file, recordId: existing.record.id };
  // The edits' offsets locate text in the entry as it was read, so a file that has changed since cannot take them.
  if (hashContent(current) !== existing.record.version) {
    const message = 'The file has changed since it was read.';
    return { ok: false, findings: [{ ...base, code: 'conflict', severity: 'error', message }] };
  }
  const parsed = parseRecordFile(current);
  if (!parsed.ok)
    return { ok: false, findings: [{ ...base, code: 'schema', severity: 'error', message: parsed.message }] };
  // The frontmatter's source starts after the opening delimiter's line, and the body is the file's suffix.
  const frontmatterStart = current.indexOf('\n') + 1;
  const bodyStart = current.length - parsed.body.length;
  const splices: Splice[] = [];
  const unapplied: FrontmatterEdit[] = [];
  for (const edit of edits.fields) {
    const splice = locateScalar(parsed.document, edit);
    if (splice === undefined) unapplied.push(edit);
    else splices.push({ ...splice, start: splice.start + frontmatterStart, end: splice.end + frontmatterStart });
  }
  for (const edit of edits.body) splices.push({ ...edit, start: edit.start + bodyStart, end: edit.end + bodyStart });
  const content = applySplices(current, splices);
  const before = await checkCandidate(context, file, existing.filename, current);
  const after = await checkCandidate(context, file, existing.filename, content);
  const added = listAddedErrors(before.findings, after.findings);
  if (added.length > 0) return { ok: false, findings: added };
  const written = edits.dryRun !== true && content !== current;
  if (written) await writeFile(path.join(context.root, file), content);
  return { ok: true, record: after.entry.record, unapplied, written };
}

// region | Helpers

interface Splice {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** Applies non-overlapping splices from the last to the first, so that each offset still names the original text. */
function applySplices(text: string, splices: readonly Splice[]): string {
  const lastFirst = splices.toSorted((left, right) => right.start - left.start);
  let result = text;
  for (const splice of lastFirst) {
    result = result.slice(0, splice.start) + splice.text + result.slice(splice.end);
  }
  return result;
}

/** Reports whether a value is a scalar, a sequence, or a map, rather than an alias or a pair. */
function isNode(value: unknown): value is Node {
  return isScalar(value) || isSeq(value) || isMap(value);
}

/** Returns the errors of `after` beyond those of `before`, counting each code and field pair as often as it occurs. */
function listAddedErrors(before: readonly Finding[], after: readonly Finding[]): Finding[] {
  const remaining = new Map<string, number>();
  for (const finding of before) {
    if (finding.severity !== 'error') continue;
    const key = toErrorKey(finding);
    remaining.set(key, (remaining.get(key) ?? 0) + 1);
  }
  return after.filter((finding) => {
    if (finding.severity !== 'error') return false;
    const key = toErrorKey(finding);
    const count = remaining.get(key) ?? 0;
    if (count === 0) return true;
    remaining.set(key, count - 1);
    return false;
  });
}

/**
 * Returns the splice of the frontmatter's source that writes the edit's value over the scalar at its pointer, in the
 * scalar's own quoting, or `undefined` when the pointer does not reach a plain or quoted scalar.
 */
function locateScalar(document: Document, edit: FrontmatterEdit): Splice | undefined {
  if (!SAFE_VALUE.test(edit.value)) return undefined;
  const segments = edit.pointer
    .split('/')
    .slice(1)
    .map((segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~'));
  let node: unknown = document.contents;
  for (const segment of segments) {
    node = readChild(node, segment);
    if (node === undefined) return undefined;
  }
  if (!isScalar(node) || node.range === undefined || node.range === null) return undefined;
  const [start, valueEnd] = node.range;
  if (node.type === 'PLAIN') return { start, end: valueEnd, text: edit.value };
  if (node.type === 'QUOTE_DOUBLE') return { start, end: valueEnd, text: `"${edit.value}"` };
  if (node.type === 'QUOTE_SINGLE') return { start, end: valueEnd, text: `'${edit.value}'` };
  return undefined;
}

/** Returns the child of a sequence or a map that a pointer segment names, or `undefined` for any other node. */
function readChild(node: unknown, segment: string): Node | undefined {
  if (isSeq(node)) {
    const item: unknown = node.items[Number(segment)];
    return isNode(item) ? item : undefined;
  }
  if (isMap(node)) {
    const item: unknown = node.get(segment, true);
    return isNode(item) ? item : undefined;
  }
  return undefined;
}

/** Returns the key by which two errors count as the same: their code and their field. */
function toErrorKey(finding: Finding): string {
  return `${finding.code}\0${finding.field ?? ''}`;
}

// endregion | Helpers
