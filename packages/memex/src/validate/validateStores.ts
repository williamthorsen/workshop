import type { Finding, ValidateOptions } from '../model/types.ts';
import { SUPPORTED_SPEC_VERSIONS } from '../schemas/coreSchemas.ts';
import type { LoadedStore } from '../store/LoadedStore.ts';
import { MANIFEST_PATH } from '../store/readManifest.ts';
import type { StoreSet } from '../store/StoreSet.ts';
import { checkDuplicateIdentifiers, checkDuplicateIds, checkDuplicateSlugs } from './checkDuplicates.ts';
import { checkFiles } from './checkFiles.ts';
import { checkRecords } from './checkRecords.ts';
import { checkReferences, type ResolvedEntry, type ResolveEntry } from './checkReferences.ts';

/**
 * Validates the given stores of a set, resolving references across the whole set, then runs the caller's store
 * checks on the set. A store whose `spec-version` this package does not support is validated no further than that
 * finding. Duplicate ids are compared across the whole set when `acrossSet` is true, and within each store otherwise.
 */
export async function validateStores(
  set: StoreSet,
  targets: readonly LoadedStore[],
  options: ValidateOptions,
  acrossSet: boolean,
): Promise<Finding[]> {
  const resolve = createResolver(set.loaded);
  const findings: Finding[] = [];
  for (const store of targets) {
    findings.push(...attributeTo(store, checkStore(store, resolve)));
    if (!acrossSet) findings.push(...checkDuplicateIds([store]));
  }
  if (acrossSet) findings.push(...checkDuplicateIds(set.loaded));
  const checks = options.checks ?? [];
  for (const check of checks) {
    findings.push(...(await check(set)));
  }
  return findings;
}

/** Returns a resolver over every record of the given stores, keyed by id. */
export function createResolver(stores: readonly LoadedStore[]): ResolveEntry {
  const index = new Map<string, ResolvedEntry>();
  for (const store of stores) {
    for (const entry of store.entries) {
      if (!index.has(entry.record.id)) {
        index.set(entry.record.id, { entry, storeId: store.manifest.id, visibility: store.manifest.visibility });
      }
    }
  }
  return (ulid) => index.get(ulid);
}

// region | Helpers

/** Returns copies of the given findings that name the store whose files they concern. */
function attributeTo(store: LoadedStore, findings: readonly Finding[]): Finding[] {
  return findings.map((finding) => ({ ...finding, storeId: store.manifest.id }));
}

/** Runs the core checks of one store, or reports only its spec version when this package does not support it. */
function checkStore(store: LoadedStore, resolve: ResolveEntry): Finding[] {
  const specVersion = store.manifest['spec-version'];
  if (!SUPPORTED_SPEC_VERSIONS.includes(specVersion)) {
    return [
      ...store.loadFindings,
      {
        code: 'unsupported-spec-version',
        severity: 'error',
        path: MANIFEST_PATH,
        field: 'spec-version',
        message: `This package supports spec-version ${SUPPORTED_SPEC_VERSIONS.join(', ')}, not ${specVersion}.`,
      },
    ];
  }
  return [
    ...store.loadFindings,
    ...checkRecords(store),
    ...checkReferences(store, resolve),
    ...checkFiles(store),
    ...checkDuplicateSlugs(store),
    ...checkDuplicateIdentifiers(store),
  ];
}

// endregion | Helpers
