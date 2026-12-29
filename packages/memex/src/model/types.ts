import type { JsonSchema } from '../schemas/coreSchemas.ts';
import type { FileSource } from '../sources/file-source.ts';
import type { StoreSet } from '../store/StoreSet.ts';

/** A record read from a store. It is plain data, which serializes to JSON without loss. */
export interface MemexRecord<TFields = Record<string, unknown>> {
  readonly id: string;
  /** The whole frontmatter as written, with the field names of the file. */
  readonly fields: Readonly<TFields>;
  readonly body: string;
  /** The record file's path, relative to the store root. */
  readonly path: string;
  readonly storeId: string;
  /** A hash of the file's content, which changes with every edit. */
  readonly version: string;
}

/** A reference from a record to another, in a frontmatter field or in the body. */
export interface RecordLink {
  /** The frontmatter field that contains the reference; absent for a link in the body. */
  field?: string;
  targetId: string;
  label?: string;
}

/** An open task as `openTasks` lists it, with whether its due date has passed. */
export interface OpenTask {
  readonly record: MemexRecord;
  readonly overdue: boolean;
}

/** A problem that validation or a failed write reports. */
export interface Finding {
  code: string;
  severity: 'error' | 'warning';
  /** The file that the finding concerns, relative to its store's root. */
  path: string;
  /** The id of the store whose file the finding concerns; validation sets it, and a failed write omits it. */
  storeId?: string;
  recordId?: string;
  field?: string;
  message: string;
}

/** Narrows `list` to the records of a type, a kind, or every one of a set of tags. */
export interface RecordQuery {
  recordType?: string;
  kind?: string;
  tags?: string[];
}

/** The settings of a record type, or of a kind, in `store.yaml`. */
export interface RecordTypeSettings {
  readonly schema?: string;
  readonly directory?: string;
  readonly kinds?: Readonly<Record<string, KindSettings>>;
  readonly 'has-slug'?: boolean;
  readonly verbatim?: boolean;
}

/** The settings of one kind of a record type in `store.yaml`. */
export interface KindSettings {
  readonly schema?: string;
  readonly directory?: string;
  readonly verbatim?: boolean;
}

/** A store's `store.yaml`, with the field names of the file. */
export interface StoreManifest {
  readonly 'spec-version': number;
  readonly id: string;
  readonly title: string;
  readonly scope: string;
  readonly visibility: StoreVisibility;
  readonly sidecars?: readonly string[];
  readonly 'record-types': Readonly<Record<string, RecordTypeSettings>>;
}

/** How widely a store is shared, from least to most. */
export type StoreVisibility = 'private' | 'shared' | 'public';

/** Options for `validate`. */
export interface ValidateOptions {
  /** The store's own checks, which run after the core checks. */
  checks?: StoreCheck[];
}

/** Reports findings on the opened stores under codes of its own. It reads other files through each store's `files`. */
export type StoreCheck = (stores: StoreSet) => Finding[] | Promise<Finding[]>;

/** One store of an opened `StoreSet`. */
export interface Store {
  readonly root: string;
  readonly manifest: StoreManifest;
  /** The store's files, through which a store check or an app reads a sidecar file or an attachment. */
  readonly files: FileSource;
  /** Returns the common schema, the type's schema, the store's overlay, and the kind's schema, composed. */
  schemaFor(recordType: string, kind?: string): JsonSchema;
  list(query?: RecordQuery): MemexRecord[];
  get(id: string): MemexRecord | undefined;
  validate(options?: ValidateOptions): Promise<Finding[]>;
  /** Writes a new record. Throws for a store opened from a `FileSource`, which is read-only. */
  create(input: NewRecord): Promise<WriteResult>;
  /** Changes the named fields, or the body, of a record in place. Throws for a read-only store or an unknown id. */
  update(id: string, changes: RecordChanges, options?: UpdateOptions): Promise<WriteResult>;
  /** Writes a new record that supersedes the given one, which stays unchanged. */
  supersede(id: string, input: NewRecord): Promise<WriteResult>;
}

/** The outcome of a write: the record as written, or the findings that prevented the write. */
export type WriteResult = { ok: true; record: MemexRecord; warnings: Finding[] } | { ok: false; findings: Finding[] };

/** A record to create. */
export interface NewRecord {
  /** The frontmatter. `create` mints `id` and sets `created-at` when the input lacks them; an import supplies both. */
  fields: Record<string, unknown>;
  body?: string;
  /** The folder under `records/`, by default the directory of the record's kind or type. */
  directory?: string;
  /** The filename's slug, by default derived from the title. */
  slug?: string;
}

/** The changes that `update` makes: each named field is set, or removed when its value is `undefined`. */
export interface RecordChanges {
  fields?: Record<string, unknown>;
  body?: string;
}

/** Options for `update`. */
export interface UpdateOptions {
  /** The `version` that the editor read. The update fails with a `conflict` finding when the file has changed since. */
  ifVersion?: string;
}
