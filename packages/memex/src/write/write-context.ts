import path from 'node:path';

import type { StoreManifest } from '../model/types.ts';
import { parseRecordFilename } from '../records/record-filename.ts';
import type { FileSource } from '../sources/file-source.ts';
import type { LoadedStore } from '../store/LoadedStore.ts';
import { loadStoreHeader, readRecordEntry, type RecordEntry } from '../store/store-files.ts';
import type { ReferenceTarget, StoreSchemas } from '../store/StoreSchemas.ts';
import type { ResolveEntry } from '../validate/checkReferences.ts';
import { createResolver } from '../validate/validateStores.ts';
import type { SlugCandidate } from './rewriteBareSlugs.ts';

/** What a write knows of its store: its manifest, schemas, and listing, and how to reach the records it names. */
export interface WriteContext {
  /** The store's directory, into which the write goes. */
  readonly root: string;
  readonly files: FileSource;
  readonly manifest: StoreManifest;
  readonly schemas: StoreSchemas;
  readonly listed: ReadonlySet<string>;
  /** Reads the records that a write's references name, keyed by ULID, and returns a resolver over them. */
  prepareResolver(ulids: readonly string[]): Promise<ResolveEntry>;
  /** Returns the records of the store that have a slug and match a reference's target. */
  findSlugCandidates(slug: string, target: ReferenceTarget): Promise<SlugCandidate[]>;
}

/** Creates the context of a write into a store of an opened set, which resolves references across the set. */
export function createSnapshotContext(store: LoadedStore, stores: readonly LoadedStore[]): WriteContext {
  const resolve = createResolver(stores);
  return {
    root: store.root,
    files: store.files,
    manifest: store.manifest,
    schemas: store.schemas,
    listed: store.listedFiles,
    prepareResolver: () => Promise.resolve(resolve),
    findSlugCandidates: (slug, target) =>
      Promise.resolve(store.entries.filter((entry) => matchesTarget(entry, slug, target)).map(toCandidate)),
  };
}

/**
 * Creates the context of a write into a store's directory that reads only the store's header and the records that
 * the write names. A reference that is not in the store is `unseen`, because the other stores are not open.
 */
export async function createDirectoryContext(files: FileSource): Promise<WriteContext> {
  const { manifest, schemas, listed } = await loadStoreHeader(files);
  const recordFiles = [...listed].filter((file) => file.startsWith('records/'));
  const cache = new Map<string, Promise<RecordEntry | undefined>>();
  async function readEntry(file: string): Promise<RecordEntry | undefined> {
    let entry = cache.get(file);
    if (entry === undefined) {
      entry = readRecordEntry(files, file, manifest, schemas, []);
      cache.set(file, entry);
    }
    return entry;
  }
  return {
    root: files.root,
    files,
    manifest,
    schemas,
    listed,
    async prepareResolver(ulids) {
      const wanted = new Set(ulids);
      const entries = new Map<string, RecordEntry>();
      for (const file of recordFiles) {
        const ulid = parseRecordFilename(path.posix.basename(file))?.ulid;
        if (ulid === undefined || !wanted.has(ulid)) continue;
        const entry = await readEntry(file);
        if (entry !== undefined) entries.set(ulid, entry);
      }
      return (ulid) => {
        const entry = entries.get(ulid);
        return entry === undefined ? 'unseen' : { entry, storeId: manifest.id, visibility: manifest.visibility };
      };
    },
    async findSlugCandidates(slug, target) {
      const candidates: SlugCandidate[] = [];
      for (const file of recordFiles) {
        if (parseRecordFilename(path.posix.basename(file))?.slug !== slug) continue;
        const entry = await readEntry(file);
        if (entry !== undefined && matchesTarget(entry, slug, target)) candidates.push(toCandidate(entry));
      }
      return candidates;
    },
  };
}

// region | Helpers

function matchesTarget(entry: RecordEntry, slug: string, target: ReferenceTarget): boolean {
  const { fields } = entry.record;
  return (
    entry.filename.slug === slug &&
    (target.recordType === undefined || fields['record-type'] === target.recordType) &&
    (target.kind === undefined || fields['kind'] === target.kind)
  );
}

function toCandidate(entry: RecordEntry): SlugCandidate {
  return { file: entry.record.path, ulid: entry.filename.ulid, slug: entry.filename.slug ?? '' };
}

// endregion | Helpers
