import type { ErrorObject } from 'ajv';

import type { Finding, StoreManifest } from '../model/types.ts';
import type { LoadedStore } from '../store/LoadedStore.ts';
import type { RecordEntry } from '../store/store-files.ts';
import type { StoreSchemas } from '../store/StoreSchemas.ts';

/**
 * Reports each record whose `id` differs from the ULID of its filename, whose type or kind the store does not
 * declare, or whose frontmatter its composed schema rejects.
 */
export function checkRecords(store: LoadedStore): Finding[] {
  return store.entries.flatMap((entry) => checkRecordEntry(store.manifest, store.schemas, entry));
}

/** Reports the findings of `checkRecords` on one record of a store with the given manifest and schemas. */
export function checkRecordEntry(manifest: StoreManifest, schemas: StoreSchemas, entry: RecordEntry): Finding[] {
  const { record, filename } = entry;
  const findings: Finding[] = [];
  const base = { path: record.path, recordId: record.id };
  if (typeof record.fields['id'] === 'string' && record.fields['id'] !== filename.ulid) {
    findings.push({
      ...base,
      code: 'id-filename-mismatch',
      severity: 'error',
      field: 'id',
      message: `The id ${record.fields['id']} differs from the ULID ${filename.ulid} of the filename.`,
    });
  }
  const recordType = record.fields['record-type'];
  const kind = typeof record.fields['kind'] === 'string' ? record.fields['kind'] : undefined;
  const settings = typeof recordType === 'string' ? manifest['record-types'][recordType] : undefined;
  if (typeof recordType === 'string' && settings === undefined) {
    findings.push({
      ...base,
      code: 'unknown-record-type',
      severity: 'error',
      field: 'record-type',
      message: `The store does not declare the record type ${recordType}.`,
    });
  }
  const isKnownKind = settings?.kinds === undefined || (kind !== undefined && Object.hasOwn(settings.kinds, kind));
  if (settings !== undefined && !isKnownKind) {
    findings.push({
      ...base,
      code: 'unknown-kind',
      severity: 'error',
      field: 'kind',
      message: `The record type ${String(recordType)} does not declare the kind ${kind ?? '(none)'}.`,
    });
  }
  const validate =
    typeof recordType === 'string' && settings !== undefined
      ? schemas.validatorFor(recordType, isKnownKind ? kind : undefined)
      : schemas.commonValidator();
  // A bare slug fails the reference pattern; the reference check reports it as `unresolved-slug` instead.
  const bareSlugPointers = new Set(
    entry.occurrences
      .filter((occurrence) => occurrence.parsed?.form === 'bare-slug')
      .map((occurrence) => occurrence.pointer)
      .filter((pointer) => pointer !== undefined),
  );
  if (!validate(record.fields)) {
    findings.push(...toSchemaFindings(validate.errors ?? [], record.path, record.id, bareSlugPointers));
  }
  return findings;
}

// region | Helpers

function readField(error: ErrorObject): string | undefined {
  const first = error.instancePath.split('/', 2)[1];
  if (first !== undefined && first !== '') return first.replaceAll('~1', '/').replaceAll('~0', '~');
  const params: Record<string, unknown> = error.params;
  for (const key of ['missingProperty', 'additionalProperty', 'unevaluatedProperty']) {
    const value = params[key];
    if (typeof value === 'string') return value;
  }
  return undefined;
}

/**
 * Converts the errors of a schema validator into findings on one record. An error inside a failed `anyOf` or `oneOf`
 * branch is dropped in favour of the error on the combinator, and so is an error on a value at one of the
 * `ignoredPointers`.
 */
function toSchemaFindings(
  errors: readonly ErrorObject[],
  path: string,
  recordId: string,
  ignoredPointers: ReadonlySet<string> = new Set(),
): Finding[] {
  const combinators = errors
    .filter((error) => error.keyword === 'anyOf' || error.keyword === 'oneOf')
    .map((error) => `${error.schemaPath}/`);
  const seen = new Set<string>();
  const findings: Finding[] = [];
  for (const error of errors) {
    if (ignoredPointers.has(error.instancePath)) continue;
    if (combinators.some((prefix) => error.schemaPath.startsWith(prefix))) continue;
    const field = readField(error);
    const message = `${error.instancePath || '/'} ${error.message ?? 'is invalid'}`;
    const key = `${field ?? ''}\0${message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    findings.push({
      code: 'schema',
      severity: 'error',
      path,
      recordId,
      ...(field !== undefined && { field }),
      message,
    });
  }
  return findings;
}

// endregion | Helpers
