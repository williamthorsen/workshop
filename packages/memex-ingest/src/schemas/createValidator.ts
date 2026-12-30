import { Ajv2020, type ErrorObject } from 'ajv/dist/2020.js';
import addFormatsModule from 'ajv-formats';

/** Creates a 2020-12 validator that reports every violation and knows the `date` and `date-time` formats. */
export function createValidator(): Ajv2020 {
  const ajv = new Ajv2020({ allErrors: true });
  addFormats(ajv, ['date', 'date-time']);
  return ajv;
}

/** Formats Ajv's errors as one `<path>: <message>` line each, naming the root as `/`. */
export function formatValidationErrors(errors: readonly ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map((error) => {
    const at = error.instancePath === '' ? '/' : error.instancePath;
    const extra = error.keyword === 'additionalProperties' ? ` (${String(error.params['additionalProperty'])})` : '';
    return `${at}: ${error.message ?? 'is invalid'}${extra}`;
  });
}

// region | Helpers

// `ajv-formats` ships CommonJS whose default export, under NodeNext resolution, is the module namespace.
const addFormats = addFormatsModule.default;

// endregion | Helpers
