import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { Document } from 'yaml';

import { deriveSlug, isSlug } from '../ids/deriveSlug.ts';
import { mintId } from '../ids/mintId.ts';
import { isUlid } from '../ids/ulid-format.ts';
import type {
  Finding,
  KindSettings,
  NewRecord,
  RecordTypeSettings,
  StoreManifest,
  WriteResult,
} from '../model/types.ts';
import { serializeRecordFile } from '../records/parseRecordFile.ts';
import { formatRecordFilename, parseRecordFilename } from '../records/record-filename.ts';
import { SUPPORTED_SPEC_VERSIONS } from '../schemas/coreSchemas.ts';
import { collectReferences } from '../store/collectReferences.ts';
import { MANIFEST_PATH } from '../store/readManifest.ts';
import { RECORDS_DIRECTORY } from '../store/store-files.ts';
import { checkCandidate } from './checkCandidate.ts';
import { rewriteBareSlugs } from './rewriteBareSlugs.ts';
import type { WriteContext } from './write-context.ts';

/**
 * Creates a record in the context's store: mints the id and sets `created-at` unless the input supplies them,
 * resolves each bare slug, checks the record as `validate` would, and writes it into its directory only when the
 * checks report no error. Refuses to overwrite a file.
 */
export async function writeNewRecord(context: WriteContext, input: NewRecord): Promise<WriteResult> {
  const fields = structuredClone(input.fields);
  fields['id'] ??= mintId();
  fields['created-at'] ??= formatTimestamp(new Date());
  const placement = placeRecord(context, input, fields);
  if (!placement.ok) return { ok: false, findings: placement.findings };
  const { file, filename } = placement;
  const findings = await rewriteBareSlugs(
    fields,
    collectReferences(fields, input.body ?? '', context.schemas),
    file,
    async (slug, target) => context.findSlugCandidates(slug, target),
  );
  if (findings.length > 0) return { ok: false, findings };
  const recordType = typeof fields['record-type'] === 'string' ? fields['record-type'] : undefined;
  const kind = typeof fields['kind'] === 'string' ? fields['kind'] : undefined;
  const verbatim = context.schemas.isVerbatim(recordType, kind);
  const content = serializeRecordFile(new Document(fields), input.body ?? '', { verbatim });
  const checked = await checkCandidate(context, file, filename, content);
  if (checked.findings.some((finding) => finding.severity === 'error'))
    return { ok: false, findings: checked.findings };
  const target = path.join(context.root, file);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, content, { flag: 'wx' });
  return { ok: true, record: checked.entry.record, warnings: checked.findings };
}

/** Formats a time as the format's UTC timestamp, `YYYY-MM-DDTHH:MM:SSZ`. */
export function formatTimestamp(at: Date): string {
  return at.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

// region | Helpers

type Failure = Omit<Finding, 'severity' | 'path'> & { path?: string };

type Placement =
  { ok: true; file: string; filename: { ulid: string; slug?: string } } | { ok: false; findings: Finding[] };

type TypeResolution =
  | { ok: true; id: string; recordType: string; settings: RecordTypeSettings; kindSettings?: KindSettings }
  | { ok: false; failure: Failure };

function chooseSlug(
  input: NewRecord,
  fields: Record<string, unknown>,
  settings: RecordTypeSettings,
): Failure | { slug?: string } {
  if (settings['has-slug'] === false) return {};
  const title = typeof fields['title'] === 'string' ? fields['title'] : '';
  const slug = input.slug ?? deriveSlug(title);
  if (isSlug(slug)) return { slug };
  const field = input.slug === undefined ? 'title' : 'slug';
  return { code: 'schema', field, message: `No valid slug can be made from the ${field}.` };
}

function placeRecord(context: WriteContext, input: NewRecord, fields: Record<string, unknown>): Placement {
  const resolved = resolveType(context.manifest, fields);
  if (!resolved.ok) return toFailure(resolved.failure);
  const { id, recordType, settings, kindSettings } = resolved;
  const slugChoice = chooseSlug(input, fields, settings);
  if ('code' in slugChoice) return toFailure({ ...slugChoice, recordId: id });
  const { slug } = slugChoice;
  const directory = path.posix.normalize(
    input.directory ?? kindSettings?.directory ?? settings.directory ?? recordType,
  );
  if (directory.startsWith('..') || path.posix.isAbsolute(directory)) {
    return toFailure({ code: 'schema', recordId: id, message: `The directory ${directory} is not inside records/.` });
  }
  const file = `${RECORDS_DIRECTORY}${directory === '.' ? '' : `${directory}/`}${formatRecordFilename(id, slug)}`;
  const existing = [...context.listed].find((listed) => parseRecordFilename(path.posix.basename(listed))?.ulid === id);
  if (existing !== undefined) {
    const message = `The id is taken by ${existing}.`;
    return toFailure({ code: 'duplicate-id', recordId: id, field: 'id', path: file, message });
  }
  return { ok: true, file, filename: { ulid: id, ...(slug !== undefined && { slug }) } };
}

function resolveType(manifest: StoreManifest, fields: Record<string, unknown>): TypeResolution {
  if (!SUPPORTED_SPEC_VERSIONS.includes(manifest['spec-version'])) {
    const failure = {
      code: 'unsupported-spec-version',
      field: 'spec-version',
      message: 'The store cannot be written.',
    };
    return { ok: false, failure };
  }
  const id = fields['id'];
  if (typeof id !== 'string' || !isUlid(id)) {
    return { ok: false, failure: { code: 'schema', field: 'id', message: 'The id is not a ULID.' } };
  }
  const recordType = fields['record-type'];
  const settings = typeof recordType === 'string' ? manifest['record-types'][recordType] : undefined;
  if (typeof recordType !== 'string' || settings === undefined) {
    const message = `The store does not declare the record type ${String(recordType)}.`;
    return { ok: false, failure: { code: 'unknown-record-type', recordId: id, field: 'record-type', message } };
  }
  const kind = typeof fields['kind'] === 'string' ? fields['kind'] : undefined;
  const kindSettings = kind === undefined ? undefined : settings.kinds?.[kind];
  if (settings.kinds !== undefined && kindSettings === undefined) {
    const message = `The record type ${recordType} does not declare the kind ${kind ?? '(none)'}.`;
    return { ok: false, failure: { code: 'unknown-kind', recordId: id, field: 'kind', message } };
  }
  return { ok: true, id, recordType, settings, ...(kindSettings !== undefined && { kindSettings }) };
}

function toFailure(failure: Failure): Placement {
  return { ok: false, findings: [{ severity: 'error', path: MANIFEST_PATH, ...failure }] };
}

// endregion | Helpers
