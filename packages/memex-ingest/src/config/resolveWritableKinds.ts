import type { Store } from '@williamthorsen/memex';

import type { WritableKind } from '../model/types.ts';
import { type IngestConfig, IngestConfigError } from './readIngestConfig.ts';

/**
 * Returns the config's writable kinds, each with its composed schema from the store, after checking that `store.yaml`
 * declares each of them and the evidence kind. A kind is required, and must be declared, for a type that declares
 * kinds. Throws an `IngestConfigError` naming `file` with every violation.
 */
export function resolveWritableKinds(config: IngestConfig, store: Store, file: string): WritableKind[] {
  const violations = config.kinds.flatMap((entry, index) =>
    checkDeclared(store, entry.recordType, entry.kind, `/kinds/${index}`),
  );
  if (config.evidence !== undefined) {
    violations.push(...checkDeclared(store, config.evidence.recordType, config.evidence.kind, '/evidence'));
  }
  if (violations.length > 0) throw new IngestConfigError(file, violations);
  return config.kinds.map((entry) => ({ ...entry, schema: store.schemaFor(entry.recordType, entry.kind) }));
}

// region | Helpers

/** Returns the violations of a record type and kind that the store's manifest does not declare. */
function checkDeclared(store: Store, recordType: string, kind: string | undefined, at: string): string[] {
  const settings = store.manifest['record-types'][recordType];
  if (settings === undefined) return [`${at}: store.yaml does not declare the record type ${recordType}`];
  const declared = settings.kinds;
  if (declared === undefined) return [];
  if (kind === undefined) return [`${at}: ${recordType} declares kinds in store.yaml, so the entry needs a kind`];
  if (!Object.hasOwn(declared, kind)) return [`${at}: store.yaml does not declare the kind ${kind} of ${recordType}`];
  return [];
}

// endregion | Helpers
