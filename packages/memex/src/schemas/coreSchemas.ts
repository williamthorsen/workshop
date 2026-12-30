import { CORE_SCHEMAS } from '../generated/core-schemas.ts';

/** The base URI of the version-1 schemas, under which each shipped schema's `$id` is its filename. */
export const CORE_SCHEMA_BASE =
  'https://raw.githubusercontent.com/williamthorsen/workshop/main/packages/memex/schemas/v1/';

/** The record types that the format defines. */
export const CORE_RECORD_TYPES = ['assertion', 'document', 'entity', 'event', 'task'] as const;

/** The `spec-version` values that this package can validate. */
export const SUPPORTED_SPEC_VERSIONS: readonly number[] = [1];

/** A record type that the format defines. */
export type CoreRecordType = (typeof CORE_RECORD_TYPES)[number];

/** The names of the shipped schema files, without their `.schema.json` suffix. */
export type CoreSchemaName = CoreRecordType | 'common' | 'store';

/** A JSON Schema, as a plain object. */
export type JsonSchema = Record<string, unknown>;

/** The names of the shipped schemas. */
export const CORE_SCHEMA_NAMES: readonly CoreSchemaName[] = ['common', 'store', ...CORE_RECORD_TYPES];

const schemaCache = new Map<CoreSchemaName, JsonSchema>();

/** Returns the `$id` of the shipped schema with the given name. */
export function getCoreSchemaId(name: CoreSchemaName): string {
  return `${CORE_SCHEMA_BASE}${name}.schema.json`;
}

/** Reports whether the given record type is one that the format defines. */
export function isCoreRecordType(recordType: string): recordType is CoreRecordType {
  return CORE_RECORD_TYPES.some((coreType) => coreType === recordType);
}

/** Returns the shipped version-1 schemas, which the package embeds so that a bundler inlines them. */
export function readCoreSchemas(): ReadonlyMap<CoreSchemaName, JsonSchema> {
  if (schemaCache.size === 0) {
    for (const name of CORE_SCHEMA_NAMES) {
      schemaCache.set(name, CORE_SCHEMAS[name]);
    }
  }
  return schemaCache;
}
