import type {
  Finding,
  MemexRecord,
  NewRecord,
  RecordChanges,
  RecordQuery,
  Store,
  StoreManifest,
  UpdateOptions,
  ValidateOptions,
  WriteResult,
} from '../model/types.ts';
import { formatReference } from '../references/parseReference.ts';
import type { JsonSchema } from '../schemas/coreSchemas.ts';
import type { FileSource } from '../sources/file-source.ts';
import { validateStores } from '../validate/validateStores.ts';
import { updateRecord } from '../write/updateRecord.ts';
import { createSnapshotContext, type WriteContext } from '../write/write-context.ts';
import { writeNewRecord } from '../write/writeNewRecord.ts';
import { loadStoreHeader, readRecordEntry, type RecordEntry, RECORDS_DIRECTORY } from './store-files.ts';
import type { StoreSchemas } from './StoreSchemas.ts';
import type { StoreSet } from './StoreSet.ts';

/** A store read from a `FileSource` into a snapshot of its manifest, its schemas, and its records. */
export class LoadedStore implements Store {
  readonly root: string;
  readonly files: FileSource;
  readonly manifest: StoreManifest;
  readonly schemas: StoreSchemas;
  readonly entries: readonly RecordEntry[];
  /** The problems found while loading, which `validate` reports. */
  readonly loadFindings: readonly Finding[];
  /** Every file that the source lists, relative to the root. */
  readonly listedFiles: ReadonlySet<string>;
  readonly isWritable: boolean;
  private set: StoreSet | undefined;

  private constructor(
    files: FileSource,
    manifest: StoreManifest,
    schemas: StoreSchemas,
    entries: readonly RecordEntry[],
    loadFindings: readonly Finding[],
    listedFiles: ReadonlySet<string>,
    isWritable: boolean,
  ) {
    this.root = files.root;
    this.files = files;
    this.manifest = manifest;
    this.schemas = schemas;
    this.entries = entries;
    this.loadFindings = loadFindings;
    this.listedFiles = listedFiles;
    this.isWritable = isWritable;
  }

  /** Reads a store from a source. Throws when the source does not contain a readable `store.yaml`. */
  static async load(files: FileSource, isWritable: boolean): Promise<LoadedStore> {
    const { manifest, schemas, listed, findings } = await loadStoreHeader(files);
    const entries: RecordEntry[] = [];
    for (const file of listed) {
      if (!file.startsWith(RECORDS_DIRECTORY)) continue;
      const entry = await readRecordEntry(files, file, manifest, schemas, findings);
      if (entry !== undefined) entries.push(entry);
    }
    return new LoadedStore(files, manifest, schemas, entries, findings, listed, isWritable);
  }

  /** Records the set that opened this store, across which its references resolve. */
  attachTo(set: StoreSet): void {
    this.set = set;
  }

  async create(input: NewRecord): Promise<WriteResult> {
    return writeNewRecord(this.createWriteContext(), input);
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

  async supersede(id: string, input: NewRecord): Promise<WriteResult> {
    const context = this.createWriteContext();
    const { filename } = this.requireEntry(id);
    const fields = { ...input.fields, supersedes: formatReference(filename.ulid, filename.slug) };
    return writeNewRecord(context, { ...input, fields });
  }

  async update(id: string, changes: RecordChanges, options: UpdateOptions = {}): Promise<WriteResult> {
    const context = this.createWriteContext();
    return updateRecord(context, this.requireEntry(id), changes, options);
  }

  /** Validates this store, resolving its references across the set that opened it, then runs the store checks. */
  async validate(options: ValidateOptions = {}): Promise<Finding[]> {
    if (this.set === undefined) throw new Error(`The store at ${this.root} was not opened by openStores.`);
    return validateStores(this.set, [this], options, false);
  }

  private createWriteContext(): WriteContext {
    if (!this.isWritable) throw new Error(`The store at ${this.root} was opened from a FileSource and is read-only.`);
    return createSnapshotContext(this, this.set?.loaded ?? [this]);
  }

  private requireEntry(id: string): RecordEntry {
    const entry = this.entries.find((candidate) => candidate.record.id === id);
    if (entry === undefined) throw new Error(`The store ${this.manifest.id} does not contain the record ${id}.`);
    return entry;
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
