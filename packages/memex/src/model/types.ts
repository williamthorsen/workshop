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

/** A problem that validation or a failed write reports. */
export interface Finding {
  code: string;
  severity: 'error' | 'warning';
  /** The file that the finding concerns, relative to its store's root. */
  path: string;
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
  readonly slug?: boolean;
}

/** The settings of one kind of a record type in `store.yaml`. */
export interface KindSettings {
  readonly schema?: string;
  readonly directory?: string;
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
}
