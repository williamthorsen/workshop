import type { Finding, Store } from '../model/types.ts';
import { collectReferences } from '../store/collectReferences.ts';
import { LoadedStore } from '../store/LoadedStore.ts';
import { rewriteBareSlugs } from './rewriteBareSlugs.ts';
import { createSnapshotContext } from './write-context.ts';

/**
 * Returns a copy of a record's frontmatter in which each bare slug of a reference field is rewritten as
 * `<slug>--<ulid>`, with an `unresolved-slug` finding for each one that does not resolve to exactly one record. The
 * resolver searches the given store for a record of the type and kind that the field requires, outward from the folder
 * of `recordPath` to the nearest folder that contains a match. The store must come from `openStores`.
 */
export async function resolveBareSlugs(
  store: Store,
  recordPath: string,
  fields: Record<string, unknown>,
): Promise<{ fields: Record<string, unknown>; findings: Finding[] }> {
  if (!(store instanceof LoadedStore)) throw new TypeError('resolveBareSlugs takes a store that openStores opened.');
  const context = createSnapshotContext(store, [store]);
  const resolved = structuredClone(fields);
  const findings = await rewriteBareSlugs(
    resolved,
    collectReferences(resolved, '', store.schemas),
    recordPath,
    async (slug, target) => context.findSlugCandidates(slug, target),
  );
  return { fields: resolved, findings };
}
