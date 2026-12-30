import { readFileSync } from 'node:fs';
import path from 'node:path';

import { findPackageRoot } from '@williamthorsen/toolbelt.packaging';

import { CORE_SCHEMA_NAMES, type CoreSchemaName, type JsonSchema } from '../src/schemas/coreSchemas.ts';

/** Reads the shipped version-1 schemas from the package's `schemas/v1/` directory, which is their source of truth. */
export function readSchemaFiles(): ReadonlyMap<CoreSchemaName, JsonSchema> {
  const directory = path.join(findPackageRoot(import.meta.url), 'schemas', 'v1');
  return new Map(
    CORE_SCHEMA_NAMES.map((name) => [name, readSchemaFile(path.join(directory, `${name}.schema.json`))] as const),
  );
}

// region | Helpers

/** Parses the schema file at the given path, and throws unless it contains a JSON object. */
function readSchemaFile(filePath: string): JsonSchema {
  const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`The schema at ${filePath} is not a JSON object.`);
  }
  return Object.fromEntries(Object.entries(parsed));
}

// endregion | Helpers
