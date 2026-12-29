import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import type { RecordChanges, UpdateOptions, WriteResult } from '../model/types.ts';
import { parseRecordFile, serializeRecordFile } from '../records/parseRecordFile.ts';
import { hashContent, type RecordEntry } from '../store/store-files.ts';
import { checkCandidate } from './checkCandidate.ts';
import type { WriteContext } from './write-context.ts';

const IMMUTABLE_FIELDS = new Set(['id', 'record-type']);

/**
 * Changes the named fields of a record, and its body when the changes name one, in place. It reads the file again at
 * write time, so `ifVersion` is compared with the file as it is, and it edits the frontmatter's YAML document so that
 * the other fields keep their order and comments. A new field is appended.
 */
export async function updateRecord(
  context: WriteContext,
  existing: RecordEntry,
  changes: RecordChanges,
  options: UpdateOptions,
): Promise<WriteResult> {
  const file = existing.record.path;
  const base = { path: file, recordId: existing.record.id };
  const current = await context.files.readFile(file);
  if (options.ifVersion !== undefined && options.ifVersion !== hashContent(current)) {
    return {
      ok: false,
      findings: [{ ...base, code: 'conflict', severity: 'error', message: 'The file has changed since it was read.' }],
    };
  }
  const parsed = parseRecordFile(current);
  if (!parsed.ok)
    return { ok: false, findings: [{ ...base, code: 'schema', severity: 'error', message: parsed.message }] };
  const { document } = parsed;
  const changedFields = Object.entries(changes.fields ?? {});
  for (const [field, value] of changedFields) {
    if (IMMUTABLE_FIELDS.has(field) && value !== parsed.fields[field]) {
      return {
        ok: false,
        findings: [
          { ...base, code: 'schema', severity: 'error', field, message: `The ${field} of a record cannot change.` },
        ],
      };
    }
    if (value === undefined) {
      document.delete(field);
    } else {
      document.set(field, value);
    }
  }
  const recordType = document.get('record-type');
  const kind = document.get('kind');
  const verbatim = context.schemas.isVerbatim(
    typeof recordType === 'string' ? recordType : undefined,
    typeof kind === 'string' ? kind : undefined,
  );
  const content = serializeRecordFile(document, changes.body ?? parsed.body, { verbatim });
  const checked = await checkCandidate(context, file, existing.filename, content);
  if (checked.findings.some((finding) => finding.severity === 'error'))
    return { ok: false, findings: checked.findings };
  await writeFile(path.join(context.root, file), content);
  return { ok: true, record: checked.entry.record, warnings: checked.findings };
}
