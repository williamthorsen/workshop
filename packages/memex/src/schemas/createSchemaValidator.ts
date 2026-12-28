import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';

import { getCoreSchemaId, readCoreSchemas } from './coreSchemas.ts';

/** The annotation keywords that the format adds to JSON Schema. */
export const MEMEX_KEYWORDS = ['x-memex-order', 'x-memex-ref'] as const;

/**
 * Creates a strict 2020-12 validator that knows the format's keywords and formats and has every shipped schema
 * registered under its `$id`, so that no `$ref` is ever fetched.
 */
export function createSchemaValidator(): Ajv2020 {
  const ajv = new Ajv2020({ allErrors: true, strictTypes: false, strictTuples: false });
  addFormats(ajv, ['date', 'date-time', 'uri']);
  for (const keyword of MEMEX_KEYWORDS) {
    ajv.addKeyword({ keyword, schemaType: ['object', 'array'] });
  }
  for (const [name, schema] of readCoreSchemas()) {
    ajv.addSchema(schema, getCoreSchemaId(name));
  }
  return ajv;
}

// region | Helpers

// `ajv-formats` ships CommonJS whose default export, under NodeNext resolution, is the module namespace.
const addFormats = addFormatsModule.default;

// endregion | Helpers
