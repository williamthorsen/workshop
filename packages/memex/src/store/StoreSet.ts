import { readWhenSpan, type WhenSpan } from '../dates/readWhenSpan.ts';
import type {
  Finding,
  MemexRecord,
  OpenTask,
  RecordLink,
  RecordQuery,
  Store,
  ValidateOptions,
} from '../model/types.ts';
import type { FileSource } from '../sources/file-source.ts';
import { validateStores } from '../validate/validateStores.ts';
import { toRecordLinks } from './collectReferences.ts';
import { compareCodePoints } from './compareCodePoints.ts';
import { type LoadedStore, matchesQuery } from './LoadedStore.ts';
import type { RecordEntry } from './store-files.ts';

/** A source of a store: a directory, which opens writable, or a `FileSource`, which opens read-only. */
export type StoreSource = string | FileSource;

/**
 * The stores that a caller opened together, as a snapshot of their files at the time of opening, across which
 * references resolve.
 */
export class StoreSet {
  readonly stores: Store[];
  /** The loaded stores, in the order of their sources. */
  readonly loaded: readonly LoadedStore[];
  private readonly sources: readonly StoreSource[];
  private readonly reopen: (sources: readonly StoreSource[]) => Promise<StoreSet>;

  constructor(
    sources: readonly StoreSource[],
    loaded: readonly LoadedStore[],
    reopen: (sources: readonly StoreSource[]) => Promise<StoreSet>,
  ) {
    this.sources = sources;
    this.loaded = loaded;
    this.reopen = reopen;
    this.stores = [...loaded];
    for (const store of loaded) store.attachTo(this);
  }

  /** Returns every record of every store, with the store that contains it. */
  get entries(): RecordEntry[] {
    return this.loaded.flatMap((store) => store.entries);
  }

  /** Returns the entities with a contact of the given kind and value. */
  findByContact(kind: string, value: string): MemexRecord[] {
    return this.list({ recordType: 'entity' }).filter((record) =>
      readObjects(record.fields['contacts']).some((item) => item['kind'] === kind && item['value'] === value),
    );
  }

  /** Returns the records with an external ref of the given system and ref, narrowed to the kind when one is given. */
  findByExternalRef(system: string, ref: string, kind?: string): MemexRecord[] {
    return this.list().filter((record) =>
      readObjects(record.fields['external-refs']).some(
        (item) => item['system'] === system && item['ref'] === ref && (kind === undefined || item['kind'] === kind),
      ),
    );
  }

  /** Returns the entities with an identifier of the given scheme and value. */
  findByIdentifier(scheme: string, value: string): MemexRecord[] {
    return this.list({ recordType: 'entity' }).filter((record) =>
      readObjects(record.fields['identifiers']).some((item) => item['scheme'] === scheme && item['value'] === value),
    );
  }

  get(id: string): MemexRecord | undefined {
    for (const store of this.loaded) {
      const record = store.get(id);
      if (record !== undefined) return record;
    }
    return undefined;
  }

  /** Returns the frontmatter references and the body links of the given record. */
  links(id: string): RecordLink[] {
    const entry = this.entries.find((candidate) => candidate.record.id === id);
    return entry === undefined ? [] : toRecordLinks(entry.occurrences);
  }

  list(query: RecordQuery = {}): MemexRecord[] {
    return this.entries.map((entry) => entry.record).filter((record) => matchesQuery(record, query));
  }

  /**
   * Returns the tasks whose status is open, ordered by when they are due, each marked overdue when its due date has
   * passed at the given moment, by default now. A task without a readable `due-at` comes last and is never overdue.
   */
  openTasks(at: Date = new Date()): OpenTask[] {
    const now = at.getTime();
    return this.list({ recordType: 'task' })
      .filter((record) => record.fields['status'] === 'open')
      .map((record) => ({ record, span: readWhenSpan(record.fields['due-at']) }))
      .toSorted(compareByDue)
      .map(({ record, span }) => ({ record, overdue: span !== undefined && span.end <= now }));
  }

  /** Returns the records that reference the given one, which is how inverse relations are derived. */
  referrers(id: string): MemexRecord[] {
    return this.entries
      .filter((entry) => toRecordLinks(entry.occurrences).some((link) => link.targetId === id))
      .map((entry) => entry.record);
  }

  /** Reads the stores again and returns a new snapshot. */
  async refresh(): Promise<StoreSet> {
    return this.reopen(this.sources);
  }

  /** Validates every opened store and the references and ids across them, then runs the store checks. */
  async validate(options: ValidateOptions = {}): Promise<Finding[]> {
    return validateStores(this, this.loaded, options, true);
  }
}

// region | Helpers

/**
 * Orders tasks by the start of their due span, then by its end, then by path and store, with undated tasks last by
 * path and store.
 */
function compareByDue(
  left: { readonly record: MemexRecord; readonly span: WhenSpan | undefined },
  right: { readonly record: MemexRecord; readonly span: WhenSpan | undefined },
): number {
  if (left.span !== undefined && right.span !== undefined) {
    const difference = left.span.start - right.span.start || left.span.end - right.span.end;
    if (difference !== 0) return difference;
  } else if (left.span !== undefined || right.span !== undefined) {
    return left.span === undefined ? 1 : -1;
  }
  return (
    compareCodePoints(left.record.path, right.record.path) ||
    compareCodePoints(left.record.storeId, right.record.storeId)
  );
}

function readObjects(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is object => typeof item === 'object' && item !== null && !Array.isArray(item))
    .map((item) => Object.fromEntries(Object.entries(item)));
}

// endregion | Helpers
