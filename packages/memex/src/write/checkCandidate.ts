import type { Finding } from '../model/types.ts';
import { parseRecordFile } from '../records/parseRecordFile.ts';
import type { RecordFilename } from '../records/record-filename.ts';
import { createRecordEntry, type RecordEntry } from '../store/store-files.ts';
import { checkRecordEntry } from '../validate/checkRecords.ts';
import { checkEntryReferences } from '../validate/checkReferences.ts';
import type { WriteContext } from './write-context.ts';

/** A record that a write is about to put in a file, and the findings that the write's own checks reported on it. */
export interface CheckedCandidate {
  readonly entry: RecordEntry;
  readonly content: string;
  readonly findings: Finding[];
}

/**
 * Checks a record that a write would put at `file` in the same way as `validate` checks a stored one: its id, type,
 * kind, and composed schema, its references, and, for a document, its attachment.
 */
export async function checkCandidate(
  context: WriteContext,
  file: string,
  filename: RecordFilename,
  content: string,
): Promise<CheckedCandidate> {
  const parsed = parseRecordFile(content);
  if (!parsed.ok) throw new Error(`The record serialized for ${file} cannot be read back: ${parsed.message}`);
  const entry = createRecordEntry(
    file,
    filename,
    content,
    parsed.fields,
    parsed.body,
    context.manifest.id,
    context.schemas,
  );
  const { fields } = entry.record;
  const findings: Finding[] = checkRecordEntry(context.manifest, context.schemas, entry);
  const ulids = entry.occurrences
    .map((occurrence) => (occurrence.parsed?.form === 'stem' ? occurrence.parsed.ulid : undefined))
    .filter((ulid) => ulid !== undefined);
  const resolve = await context.prepareResolver(ulids);
  findings.push(...checkEntryReferences(context.manifest.visibility, entry, resolve));
  const attachment = fields['file'];
  if (fields['record-type'] === 'document' && typeof attachment === 'string' && !context.listed.has(attachment)) {
    findings.push({
      code: 'missing-file',
      severity: 'error',
      path: file,
      recordId: entry.record.id,
      field: 'file',
      message: `The attachment ${attachment} does not exist.`,
    });
  }
  return { entry, content, findings };
}
