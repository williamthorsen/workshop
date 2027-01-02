import fs from 'node:fs';
import path from 'node:path';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import type { Finding } from '../model/types.ts';
import { formatReference } from '../references/parseReference.ts';
import type { ReferenceOccurrence } from '../store/collectReferences.ts';
import { compareCodePoints } from '../store/compareCodePoints.ts';
import type { RecordEntry } from '../store/store-files.ts';
import { type BodyEdit, editRecord } from '../write/editRecord.ts';
import { type FrontmatterEdit, resolveBareSlugEdits } from '../write/rewriteBareSlugs.ts';
import { createSnapshotContext, type WriteContext } from '../write/write-context.ts';
import type { CheckedFinding } from './checkStores.ts';
import { displayPath, openContainingStore, type OpenedStore, type UnopenableStore } from './openContainingStore.ts';

/**
 * What `memex store fix` repairs: the records at or under a path, by default the store around the working directory.
 */
export interface FixOptions {
  readonly cwd: string;
  readonly path: string | undefined;
  readonly dryRun: boolean;
}

/** One reference or link that `memex store fix` rewrote, or would rewrite on a dry run. */
export interface Repair {
  /** The record's file, relative to the working directory. */
  readonly path: string;
  /** The frontmatter value's JSON Pointer, without its leading slash; absent for a body link. */
  readonly field?: string;
  /** The line of a body link. */
  readonly line?: number;
  readonly from: string;
  readonly to: string;
}

/**
 * The outcome of `memex store fix`: its repairs, the findings that it could not repair, and whether it wrote any file.
 */
export type FixResult =
  | UnopenableStore
  | {
      readonly kind: 'fixed';
      readonly dryRun: boolean;
      readonly repairs: readonly Repair[];
      /** The number of records that the repairs change. */
      readonly records: number;
      readonly findings: readonly CheckedFinding[];
      readonly written: boolean;
    };

/** The characters that would end or break a link if a title that contains one became its label. */
const LABEL_BREAKERS = /[[\]\n\r]/;

/** The characters that would also end a table cell if a title that contains one became a label in the cell. */
const TABLE_LABEL_BREAKERS = /[[\]\n\r|]/;

/**
 * Repairs the references of the records in scope: resolves each frontmatter bare slug, rewrites each reference and
 * link whose slug differs from its target's filename, and writes the target's title as the label of each link that
 * lacks one. A target in a store that is not open is left as it is. Throws a `UsageError` for a path that does not
 * exist or that is not inside a store.
 */
export async function fixStore(options: FixOptions): Promise<FixResult> {
  const cwd = fs.realpathSync(options.cwd);
  const scope = options.path === undefined ? undefined : resolveScope(cwd, options.path);
  const opened = await openContainingStore(
    cwd,
    scope === undefined
      ? 'run memex store fix inside a store, or pass a path inside one'
      : `pass a path inside a store`,
    scope?.folder,
  );
  if (opened.kind === 'unopenable') return opened;
  const prefix = scope === undefined ? '' : toPosix(path.relative(opened.store.root, scope.target));
  const context = createSnapshotContext(opened.store, opened.set.loaded);
  const targets = new Map(opened.store.entries.map((entry) => [entry.record.id, entry]));
  const repairs: Repair[] = [];
  const findings: CheckedFinding[] = [];
  let records = 0;
  let written = false;
  const inScope = opened.store.entries
    .filter((entry) => isInScope(entry.record.path, prefix))
    .toSorted((left, right) => compareCodePoints(left.record.path, right.record.path));
  for (const entry of inScope) {
    const planned = await planRepairs(opened, context, targets, entry);
    findings.push(...planned.findings.map((finding) => withStore(finding, opened.display)));
    if (planned.fields.length === 0 && planned.body.length === 0) continue;
    const result = await editRecord(context, entry, {
      fields: planned.fields.map((repair) => repair.edit),
      body: planned.body.map((repair) => repair.edit),
      dryRun: options.dryRun,
    });
    if (!result.ok) {
      findings.push(...result.findings.map((finding) => withStore(finding, opened.display)));
      continue;
    }
    const unapplied = new Set(result.unapplied.map((edit) => edit.pointer));
    const made: Repair[] = [];
    for (const { edit, repair } of planned.fields) {
      if (!unapplied.has(edit.pointer)) {
        made.push(repair);
        continue;
      }
      const message = `The value at ${repair.field ?? ''} is not a plain or quoted scalar of the file, such as one reached through an alias, and is left as it is; edit it to ${repair.to}.`;
      const finding: Finding = { ...findingBase(entry), code: 'edit-not-in-place', severity: 'warning', message };
      findings.push(withStore(finding, opened.display));
    }
    made.push(...planned.body.map((candidate) => candidate.repair));
    if (made.length === 0) continue;
    repairs.push(...made);
    records += 1;
    written ||= result.written;
  }
  return { kind: 'fixed', dryRun: options.dryRun, repairs, records, findings, written };
}

// region | Helpers

interface PlannedRepairs {
  readonly fields: Array<{ readonly edit: FrontmatterEdit; readonly repair: Repair }>;
  readonly body: Array<{ readonly edit: BodyEdit; readonly repair: Repair }>;
  readonly findings: Finding[];
}

/** Returns the members that every finding of a record names: its file and its id. */
function findingBase(entry: RecordEntry): Pick<Finding, 'path' | 'recordId'> {
  return { path: entry.record.path, recordId: entry.record.id };
}

/** Reports whether a record's file is the scope's path or lies under it; an empty prefix covers the store. */
function isInScope(file: string, prefix: string): boolean {
  return prefix === '' || file === prefix || file.startsWith(`${prefix}/`);
}

/** Returns the repairs of one body link: its target's slug and, when it lacks one, its label. */
function planLinkRepair(
  occurrence: ReferenceOccurrence,
  target: RecordEntry,
  entry: RecordEntry,
): { edit?: BodyEdit; repair?: Repair; finding?: Finding } {
  const { link, parsed } = occurrence;
  if (link === undefined || parsed?.form !== 'stem') return {};
  const slug = target.filename.slug;
  let raw = link.raw;
  if (parsed.slug !== slug) raw = raw.replace(link.target, () => formatReference(parsed.ulid, slug));
  let finding: Finding | undefined;
  const title = target.record.fields['title'];
  if (link.label === undefined && !link.isEmbed && typeof title === 'string') {
    if ((link.isInTable ? TABLE_LABEL_BREAKERS : LABEL_BREAKERS).test(title)) {
      const breakers = link.isInTable ? 'a bracket, a line break, or a `|`' : 'a bracket or a line break';
      const message = `The link on line ${link.line} is left without a label, because its target's title contains ${breakers}.`;
      finding = { ...findingBase(entry), code: 'label-not-written', severity: 'warning', message };
    } else {
      raw += `${link.isInTable ? '\\|' : '|'}${title}`;
    }
  }
  if (raw === link.raw) return finding === undefined ? {} : { finding };
  const from = `${link.isEmbed ? '!' : ''}[[${link.raw}]]`;
  const to = `${link.isEmbed ? '!' : ''}[[${raw}]]`;
  return {
    edit: { start: link.start, end: link.end, text: to },
    repair: { path: '', line: link.line, from, to },
    ...(finding !== undefined && { finding }),
  };
}

/** Returns the edits that repair one record's references, and the findings of those that it cannot repair. */
async function planRepairs(
  opened: OpenedStore,
  context: WriteContext,
  targets: ReadonlyMap<string, RecordEntry>,
  entry: RecordEntry,
): Promise<PlannedRepairs> {
  const file = displayPath(opened, entry.record.path);
  const slugs = await resolveBareSlugEdits(entry.occurrences, entry.record.path, async (slug, target) =>
    context.findSlugCandidates(slug, target),
  );
  const slugEdits = new Map(slugs.edits.map((edit) => [edit.pointer, edit]));
  const fields: PlannedRepairs['fields'] = [];
  const body: PlannedRepairs['body'] = [];
  const findings: Finding[] = slugs.findings.map((finding) => ({ ...finding, recordId: entry.record.id }));
  for (const occurrence of entry.occurrences) {
    const slugEdit = occurrence.pointer === undefined ? undefined : slugEdits.get(occurrence.pointer);
    if (slugEdit !== undefined) {
      const repair = { path: file, field: slugEdit.pointer.slice(1), from: occurrence.raw, to: slugEdit.value };
      fields.push({ edit: slugEdit, repair });
      continue;
    }
    const { parsed } = occurrence;
    if (parsed?.form !== 'stem') continue;
    const target = targets.get(parsed.ulid);
    if (target === undefined) continue;
    if (occurrence.pointer !== undefined) {
      if (parsed.slug === target.filename.slug) continue;
      const value = formatReference(parsed.ulid, target.filename.slug);
      const edit = { pointer: occurrence.pointer, value };
      fields.push({
        edit,
        repair: { path: file, field: occurrence.pointer.slice(1), from: occurrence.raw, to: value },
      });
      continue;
    }
    const planned = planLinkRepair(occurrence, target, entry);
    if (planned.finding !== undefined) findings.push(planned.finding);
    if (planned.edit !== undefined && planned.repair !== undefined) {
      body.push({ edit: planned.edit, repair: { ...planned.repair, path: file } });
    }
  }
  return { fields: sortByFieldOrder(fields, Object.keys(entry.record.fields)), body, findings };
}

/** Returns the scope that a path operand names: the path itself, and the folder from which its store is found. */
function resolveScope(cwd: string, operand: string): { target: string; folder: string } {
  const resolved = path.resolve(cwd, operand);
  if (!fs.existsSync(resolved)) throw new UsageError(`${operand}: no such file or directory`);
  const target = fs.realpathSync(resolved);
  return { target, folder: fs.statSync(target).isDirectory() ? target : path.dirname(target) };
}

/** Orders the frontmatter's repairs as its fields are ordered, which the schema's reference sites are not. */
function sortByFieldOrder(fields: PlannedRepairs['fields'], order: readonly string[]): PlannedRepairs['fields'] {
  function locate(repair: Repair): number {
    return order.indexOf(repair.field?.split('/', 1)[0] ?? '');
  }
  return fields.toSorted((left, right) => locate(left.repair) - locate(right.repair));
}

/** Returns a relative path with forward slashes, as a store lists its files. */
function toPosix(file: string): string {
  return file.split(path.sep).join('/');
}

/** Returns the finding with the displayed root of its store. */
function withStore(finding: Finding, store: string): CheckedFinding {
  return { ...finding, store };
}

// endregion | Helpers
