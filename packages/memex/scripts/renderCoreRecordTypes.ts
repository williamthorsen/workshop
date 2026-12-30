import path from 'node:path';

import { findPackageRoot } from '@williamthorsen/toolbelt.packaging';
import { compile } from 'json-schema-to-typescript';
import { format, resolveConfig } from 'prettier';

import {
  CORE_RECORD_TYPES,
  CORE_SCHEMA_BASE,
  type CoreRecordType,
  type JsonSchema,
} from '../src/schemas/coreSchemas.ts';
import { readSchemaFiles } from './readSchemaFiles.ts';

/** The path, relative to the package root, of the module that this renderer produces. */
export const GENERATED_TYPES_PATH = 'src/generated/core-records.ts';

const HEADER = `// Generated from schemas/v1 by \`pnpm run generate:types\`. Do not edit; edit the schemas and regenerate.
`;

/**
 * Renders one interface per core record type, each combining the common fields with the type's own, from the shipped
 * schemas, formatted as the repository's Prettier config formats the committed file.
 */
export async function renderCoreRecordTypes(): Promise<string> {
  const schemas = readSchemaFiles();
  const common = requireSchema(schemas.get('common'), 'common');
  const parts = [HEADER];
  for (const recordType of CORE_RECORD_TYPES) {
    const merged = mergeWithCommon(common, requireSchema(schemas.get(recordType), recordType));
    const resolved = readObject(inlineReferences(merged, common));
    parts.push(
      await compile(resolved, interfaceName(recordType), {
        additionalProperties: true,
        bannerComment: '',
        declareExternallyReferenced: false,
        format: false,
        strictIndexSignatures: false,
      }),
    );
  }
  const filePath = path.join(findPackageRoot(import.meta.url), GENERATED_TYPES_PATH);
  const options = await resolveConfig(filePath, { editorconfig: true });
  return format(parts.join('\n'), { ...options, filepath: filePath });
}

// region | Helpers

function inlineReferences(value: unknown, common: JsonSchema, isPropertyMap = false): unknown {
  if (Array.isArray(value)) return value.map((item) => inlineReferences(item, common));
  if (typeof value !== 'object' || value === null) return value;
  let schema = readObject(value);
  if (isPropertyMap) {
    return Object.fromEntries(Object.entries(schema).map(([key, item]) => [key, inlineReferences(item, common)]));
  }
  let target = schema['$ref'];
  while (typeof target === 'string') {
    const { $ref: _resolved, ...rest } = schema;
    schema = { ...resolveDefinition(target, common), ...rest };
    target = schema['$ref'] === target ? undefined : schema['$ref'];
  }
  const kept = Object.entries(schema).filter(
    ([key]) => key !== 'title' && key !== '$ref' && !key.startsWith('x-memex-'),
  );
  return Object.fromEntries(kept.map(([key, item]) => [key, inlineReferences(item, common, key === 'properties')]));
}

function interfaceName(recordType: CoreRecordType): string {
  return `${recordType.charAt(0).toUpperCase()}${recordType.slice(1)}Fields`;
}

function mergeWithCommon(common: JsonSchema, typeSchema: JsonSchema): JsonSchema {
  return {
    type: 'object',
    description: typeSchema['description'],
    required: [...readStrings(common['required']), ...readStrings(typeSchema['required'])],
    properties: { ...readObject(common['properties']), ...readObject(typeSchema['properties']) },
    $defs: common['$defs'],
  };
}

function readObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value)) : {};
}

function readStrings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function requireSchema(schema: JsonSchema | undefined, name: string): JsonSchema {
  if (schema === undefined) throw new Error(`The ${name} schema is not loaded.`);
  return schema;
}

function resolveDefinition(target: string, common: JsonSchema): Record<string, unknown> {
  const commonId = `${CORE_SCHEMA_BASE}common.schema.json`;
  const pointer = target.startsWith(commonId) ? target.slice(commonId.length) : target;
  const match = /^#\/\$defs\/([a-z-]+)$/.exec(pointer);
  const definition = match?.[1] === undefined ? undefined : readObject(common['$defs'])[match[1]];
  if (definition === undefined) throw new Error(`Cannot inline the reference ${target}.`);
  return readObject(definition);
}

// endregion | Helpers
