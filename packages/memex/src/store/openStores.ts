import { readDirectory } from '../sources/readDirectory.ts';
import { LoadedStore } from './LoadedStore.ts';
import { StoreSet, type StoreSource } from './StoreSet.ts';

/**
 * Opens the given stores together, so that references resolve across them. A string is a store's directory, which
 * opens writable; a `FileSource` opens read-only. Throws when two of the stores declare the same `id`.
 */
export async function openStores(sources: readonly StoreSource[]): Promise<StoreSet> {
  const loaded = await Promise.all(
    sources.map(async (source) =>
      typeof source === 'string' ? LoadedStore.load(readDirectory(source), true) : LoadedStore.load(source, false),
    ),
  );
  const seen = new Map<string, string>();
  for (const store of loaded) {
    const earlier = seen.get(store.manifest.id);
    if (earlier !== undefined) {
      throw new Error(`The stores at ${earlier} and ${store.root} both declare the id ${store.manifest.id}.`);
    }
    seen.set(store.manifest.id, store.root);
  }
  return new StoreSet(sources, loaded, openStores);
}
