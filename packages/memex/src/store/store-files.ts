import { createHash } from 'node:crypto';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import type { Finding, MemexRecord, StoreManifest } from '../model/types.ts';
import { parseRecordFile } from '../records/parseRecordFile.ts';
import { parseRecordFilename, type RecordFilename } from '../records/record-filename.ts';
import type { JsonSchema } from '../schemas/coreSchemas.ts';
import type { FileSource } from '../sources/file-source.ts';
import { collectReferences, type ReferenceOccurrence } from './collectReferences.ts';
import { MANIFEST_PATH, readManifest } from './readManifest.ts';
import { StoreSchemas } from './StoreSchemas.ts';

/** The folder of a store that contains its records. */
export const RECORDS_DIRECTORY = 'records/';

/** A store's manifest, its schemas, and its file listing, which a write needs without the records. */
export interface StoreHeader {
  readonly manifest: StoreManifest;
  readonly schemas: StoreSchemas;
  readonly listed: ReadonlySet<string>;
  readonly findings: Finding[];
}

/** A record of a loaded store, with what its filename and its references state. */
export interface RecordEntry {
  readonly record: MemexRecord;
  readonly filename: RecordFilename;
  readonly occurrences: readonly ReferenceOccurrence[];
}

/** Builds a record entry from a record file's parts. */
export function createRecordEntry(
  file: string,
  filename: RecordFilename,
  content: string,
  fields: Record<string, unknown>,
  body: string,
  storeId: string,
  schemas: StoreSchemas,
): RecordEntry {
  const id = typeof fields['id'] === 'string' ? fields['id'] : filename.ulid;
  const record: MemexRecord = { id, fields, body, path: file, storeId, version: hashContent(content) };
  return { record, filename, occurrences: collectReferences(fields, body, schemas) };
}

/** Reads a store's listing, manifest, and schemas. Throws when the source does not contain a readable `store.yaml`. */
export async function loadStoreHeader(files: FileSource): Promise<StoreHeader> {
  const listedFiles = await files.listFiles();
  if (!listedFiles.includes(MANIFEST_PATH)) {
    throw new Error(`${files.root} is not a memex store: ${MANIFEST_PATH} is missing.`);
  }
  const { manifest, findings } = readManifest(await files.readFile(MANIFEST_PATH), path.basename(files.root));
  const listed = new Set(listedFiles);
  const ownSchemas = await readStoreSchemas(files, manifest, listed, findings);
  const schemas = new StoreSchemas(manifest, ownSchemas);
  findings.push(...schemas.findings);
  return { manifest, schemas, listed, findings };
}

/** Returns a version of a file's content: a hex SHA-256, which changes with every edit. */
export function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

/**
 * Reads one file under `records/` into a record entry, or returns `undefined` for a sidecar and for a file that is
 * not a readable record, after adding the finding on it.
 */
export async function readRecordEntry(
  files: FileSource,
  file: string,
  manifest: StoreManifest,
  schemas: StoreSchemas,
  findings: Finding[],
): Promise<RecordEntry | undefined> {
  if (isSidecar(manifest, file.slice(RECORDS_DIRECTORY.length))) return undefined;
  const filename = parseRecordFilename(path.posix.basename(file));
  if (filename === undefined) {
    findings.push({
      code: 'not-a-record',
      severity: 'error',
      path: file,
      message: 'The file is neither a record, named <slug>--<ulid>.md or <ulid>.md, nor a declared sidecar.',
    });
    return undefined;
  }
  const content = await files.readFile(file);
  const parsed = parseRecordFile(content);
  if (!parsed.ok) {
    findings.push({ code: 'schema', severity: 'error', path: file, recordId: filename.ulid, message: parsed.message });
    return undefined;
  }
  return createRecordEntry(file, filename, content, parsed.fields, parsed.body, manifest.id, schemas);
}

/** Reports whether a path under `records/` matches one of the manifest's `sidecars` patterns. */
export function isSidecar(manifest: StoreManifest, recordsRelativePath: string): boolean {
  return (manifest.sidecars ?? []).some((pattern) => path.posix.matchesGlob(recordsRelativePath, pattern));
}

// region | Helpers

async function readStoreSchemas(
  files: FileSource,
  manifest: StoreManifest,
  listed: ReadonlySet<string>,
  findings: Finding[],
): Promise<Map<string, JsonSchema>> {
  const paths = new Set<string>();
  const typeSettings = Object.values(manifest['record-types']);
  for (const settings of typeSettings) {
    if (settings.schema !== undefined) paths.add(settings.schema);
    const kindSettings = Object.values(settings.kinds ?? {});
    for (const kind of kindSettings) {
      if (kind.schema !== undefined) paths.add(kind.schema);
    }
  }
  const schemas = new Map<string, JsonSchema>();
  for (const schemaPath of paths) {
    if (!listed.has(schemaPath)) {
      findings.push({
        code: 'missing-file',
        severity: 'error',
        path: MANIFEST_PATH,
        message: `The schema ${schemaPath} does not exist.`,
      });
      continue;
    }
    try {
      // eslint-disable-next-line unicorn/consistent-json-file-read -- `FileSource.readFile` already returns text.
      const text = await files.readFile(schemaPath);
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new Error('not an object');
      schemas.set(schemaPath, Object.fromEntries(Object.entries(parsed)));
    } catch (error) {
      findings.push({
        code: 'schema',
        severity: 'error',
        path: schemaPath,
        message: `The schema is not JSON: ${describeError(error)}`,
      });
    }
  }
  return schemas;
}

// endregion | Helpers
