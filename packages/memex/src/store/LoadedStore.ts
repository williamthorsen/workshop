import { createHash } from 'node:crypto';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import type { Finding, MemexRecord, RecordQuery, Store, StoreManifest, ValidateOptions } from '../model/types.ts';
import { parseRecordFile } from '../records/parseRecordFile.ts';
import { parseRecordFilename, type RecordFilename } from '../records/record-filename.ts';
import type { JsonSchema } from '../schemas/coreSchemas.ts';
import type { FileSource } from '../sources/file-source.ts';
import { validateStores } from '../validate/validateStores.ts';
import { collectReferences, type ReferenceOccurrence } from './collectReferences.ts';
import { MANIFEST_PATH, readManifest } from './readManifest.ts';
import { StoreSchemas } from './StoreSchemas.ts';
import type { StoreSet } from './StoreSet.ts';

/** The folder of a store that contains its records. */
export const RECORDS_DIRECTORY = 'records/';

/** A record of a loaded store, with what its filename and its references state. */
export interface RecordEntry {
  readonly record: MemexRecord;
  readonly filename: RecordFilename;
  readonly occurrences: readonly ReferenceOccurrence[];
}

/** A store read from a `FileSource` into a snapshot of its manifest, its schemas, and its records. */
export class LoadedStore implements Store {
  readonly root: string;
  private set: StoreSet | undefined;

  private constructor(
    readonly files: FileSource,
    readonly manifest: StoreManifest,
    readonly schemas: StoreSchemas,
    readonly entries: readonly RecordEntry[],
    /** The problems found while loading, which `validate` reports. */
    readonly loadFindings: readonly Finding[],
    /** Every file that the source lists, relative to the root. */
    readonly listedFiles: ReadonlySet<string>,
    readonly isWritable: boolean,
  ) {
    this.root = files.root;
  }

  /** Reads a store from a source. Throws when the source does not contain a readable `store.yaml`. */
  static async load(files: FileSource, isWritable: boolean): Promise<LoadedStore> {
    const listed = await files.listFiles();
    if (!listed.includes(MANIFEST_PATH))
      throw new Error(`${files.root} is not a memex store: ${MANIFEST_PATH} is missing.`);
    const { manifest, findings } = readManifest(await files.readFile(MANIFEST_PATH), path.basename(files.root));
    const listedSet = new Set(listed);
    const ownSchemas = await readStoreSchemas(files, manifest, listedSet, findings);
    const schemas = new StoreSchemas(manifest, ownSchemas);
    findings.push(...schemas.findings);
    const entries: RecordEntry[] = [];
    for (const file of listed) {
      if (!file.startsWith(RECORDS_DIRECTORY)) continue;
      const entry = await readRecordEntry(files, file, manifest, schemas, findings);
      if (entry !== undefined) entries.push(entry);
    }
    return new LoadedStore(files, manifest, schemas, entries, findings, listedSet, isWritable);
  }

  /** Records the set that opened this store, across which its references resolve. */
  attachTo(set: StoreSet): void {
    this.set = set;
  }

  get(id: string): MemexRecord | undefined {
    return this.entries.find((entry) => entry.record.id === id)?.record;
  }

  list(query: RecordQuery = {}): MemexRecord[] {
    return this.entries.map((entry) => entry.record).filter((record) => matchesQuery(record, query));
  }

  schemaFor(recordType: string, kind?: string): JsonSchema {
    return this.schemas.schemaFor(recordType, kind);
  }

  /** Validates this store, resolving its references across the set that opened it, then runs the store checks. */
  async validate(options: ValidateOptions = {}): Promise<Finding[]> {
    if (this.set === undefined) throw new Error(`The store at ${this.root} was not opened by openStores.`);
    return validateStores(this.set, [this], options, false);
  }
}

/** Reports whether a record matches every member of a query. */
export function matchesQuery(record: MemexRecord, query: RecordQuery): boolean {
  const { fields } = record;
  if (query.recordType !== undefined && fields['record-type'] !== query.recordType) return false;
  if (query.kind !== undefined && fields['kind'] !== query.kind) return false;
  const tags = Array.isArray(fields['tags']) ? fields['tags'] : [];
  return (query.tags ?? []).every((tag) => tags.includes(tag));
}

/** Returns a version of a file's content: a hex SHA-256, which changes with every edit. */
export function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex');
}

/** Reports whether a path under `records/` matches one of the manifest's `sidecars` patterns. */
export function isSidecar(manifest: StoreManifest, recordsRelativePath: string): boolean {
  return (manifest.sidecars ?? []).some((pattern) => path.posix.matchesGlob(recordsRelativePath, pattern));
}

// region | Helpers

async function readRecordEntry(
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
  const id = typeof parsed.fields['id'] === 'string' ? parsed.fields['id'] : filename.ulid;
  const record: MemexRecord = {
    id,
    fields: parsed.fields,
    body: parsed.body,
    path: file,
    storeId: manifest.id,
    version: hashContent(content),
  };
  return { record, filename, occurrences: collectReferences(parsed.fields, parsed.body, schemas) };
}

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
