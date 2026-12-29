import type { ErrorObject } from 'ajv';
import { parseDocument } from 'yaml';

import type { Finding, KindSettings, RecordTypeSettings, StoreManifest, StoreVisibility } from '../model/types.ts';
import { getCoreSchemaId } from '../schemas/coreSchemas.ts';
import { createSchemaValidator } from '../schemas/createSchemaValidator.ts';

/** The path of a store's manifest, relative to its root. */
export const MANIFEST_PATH = 'store.yaml';

/** A manifest read leniently, so that a store loads with the parts that are valid, and the findings on the rest. */
export interface ReadManifestResult {
  readonly manifest: StoreManifest;
  readonly findings: Finding[];
}

const VISIBILITIES: readonly StoreVisibility[] = ['private', 'shared', 'public'];

/**
 * Reads a store's `store.yaml`. Throws when it is not YAML or not a mapping, because the source is then not a store;
 * reports every violation of the store schema as a `schema` finding and keeps the values that have the right shape.
 */
export function readManifest(content: string, fallbackId: string): ReadManifestResult {
  const document = parseDocument(content, { schema: 'core' });
  const firstError = document.errors[0];
  if (firstError !== undefined) throw new Error(`${MANIFEST_PATH} is not valid YAML: ${firstError.message}`);
  const raw: unknown = document.toJS();
  if (!isObject(raw)) throw new Error(`${MANIFEST_PATH} is not a YAML mapping.`);
  const findings: Finding[] = [];
  const validate = createSchemaValidator().compile({ $ref: getCoreSchemaId('store') });
  if (!validate(raw)) {
    const errors = validate.errors ?? [];
    for (const error of errors) {
      findings.push({
        code: 'schema',
        severity: 'error',
        path: MANIFEST_PATH,
        message: describeSchemaError(error),
      });
    }
  }
  const sidecars = Array.isArray(raw['sidecars']) ? raw['sidecars'].filter(isString) : undefined;
  return {
    findings,
    manifest: {
      'spec-version': Number.isSafeInteger(raw['spec-version']) ? Number(raw['spec-version']) : 0,
      id: readString(raw['id']) ?? fallbackId,
      title: readString(raw['title']) ?? '',
      scope: readString(raw['scope']) ?? '',
      visibility: VISIBILITIES.find((visibility) => visibility === raw['visibility']) ?? 'private',
      ...(sidecars !== undefined && { sidecars }),
      'record-types': readRecordTypes(raw['record-types']),
    },
  };
}

// region | Helpers

/** Describes a schema error at its location, naming the key when the error is an unknown one. */
function describeSchemaError(error: ErrorObject): string {
  const params: Record<string, unknown> = error.params;
  const key = params['additionalProperty'];
  const suffix = typeof key === 'string' ? `: ${key}` : '';
  return `${error.instancePath || '/'} ${error.message ?? 'is invalid'}${suffix}`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown): value is string {
  return typeof value === 'string';
}

function readKindSettings(value: unknown): KindSettings {
  if (!isObject(value)) return {};
  const schema = readString(value['schema']);
  const directory = readString(value['directory']);
  const verbatim = typeof value['verbatim'] === 'boolean' ? value['verbatim'] : undefined;
  return {
    ...(schema !== undefined && { schema }),
    ...(directory !== undefined && { directory }),
    ...(verbatim !== undefined && { verbatim }),
  };
}

function readRecordTypes(value: unknown): Record<string, RecordTypeSettings> {
  if (!isObject(value)) return {};
  return Object.fromEntries(
    Object.entries(value).map(([recordType, settings]) => {
      if (!isObject(settings)) return [recordType, {}];
      const kinds = isObject(settings['kinds'])
        ? Object.fromEntries(Object.entries(settings['kinds']).map(([kind, entry]) => [kind, readKindSettings(entry)]))
        : undefined;
      const hasSlug = typeof settings['has-slug'] === 'boolean' ? settings['has-slug'] : undefined;
      return [
        recordType,
        {
          ...readKindSettings(settings),
          ...(kinds !== undefined && { kinds }),
          ...(hasSlug !== undefined && { 'has-slug': hasSlug }),
        },
      ];
    }),
  );
}

function readString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

// endregion | Helpers
