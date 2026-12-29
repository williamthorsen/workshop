import { describeError } from '@williamthorsen/toolbelt.errors';
import type { Ajv2020, ValidateFunction } from 'ajv/dist/2020.js';

import type { Finding, StoreManifest } from '../model/types.ts';
import { CORE_RECORD_TYPES, getCoreSchemaId, isCoreRecordType, type JsonSchema } from '../schemas/coreSchemas.ts';
import { createSchemaValidator } from '../schemas/createSchemaValidator.ts';

/** The record type and kind that an `x-memex-ref` annotation requires of a reference's target. */
export interface ReferenceTarget {
  readonly recordType?: string;
  readonly kind?: string;
}

/** A place in a record's frontmatter at which the composed schema declares a reference. */
export interface ReferenceSite {
  /** The property names from the frontmatter's root, with `*` for each array item. */
  readonly path: readonly string[];
  readonly target: ReferenceTarget;
}

/**
 * The schemas of one store: the shipped core schemas and the store's own, registered in one validator, from which it
 * composes the schema of a record type and kind and reads the reference fields that the composition annotates.
 */
export class StoreSchemas {
  readonly findings: readonly Finding[];
  private readonly ajv: Ajv2020;
  private readonly documents = new Map<string, JsonSchema>();
  private readonly idsByPath = new Map<string, string>();
  private readonly validators = new Map<string, ValidateFunction>();
  private readonly sites = new Map<string, ReferenceSite[]>();
  private readonly manifest: StoreManifest;

  constructor(manifest: StoreManifest, storeSchemas: ReadonlyMap<string, JsonSchema>) {
    this.manifest = manifest;
    this.ajv = createSchemaValidator();
    const findings: Finding[] = [];
    for (const name of ['common', ...CORE_RECORD_TYPES] as const) {
      const id = getCoreSchemaId(name);
      const schema = this.ajv.getSchema(id)?.schema;
      if (isJsonSchema(schema)) this.documents.set(id, schema);
    }
    for (const [schemaPath, schema] of storeSchemas) {
      const finding = this.register(schemaPath, schema);
      if (finding !== undefined) findings.push(finding);
    }
    this.findings = findings;
  }

  /** Returns the common schema, the type's schema, the store's overlay, and the kind's schema, composed. */
  schemaFor(recordType: string, kind?: string): JsonSchema {
    const settings = this.manifest['record-types'][recordType];
    if (settings === undefined) throw new Error(`The store does not declare the record type ${recordType}.`);
    const parts: string[] = [getCoreSchemaId('common')];
    const ownId = settings.schema === undefined ? undefined : this.idsByPath.get(settings.schema);
    if (isCoreRecordType(recordType)) {
      parts.push(getCoreSchemaId(recordType));
      if (ownId !== undefined) parts.push(ownId);
    } else if (ownId !== undefined) {
      parts.push(ownId);
    }
    const kindSchemaPath = kind === undefined ? undefined : settings.kinds?.[kind]?.schema;
    const kindId = kindSchemaPath === undefined ? undefined : this.idsByPath.get(kindSchemaPath);
    if (kindId !== undefined) parts.push(kindId);
    return { allOf: parts.map(($ref) => ({ $ref })) };
  }

  /**
   * Returns the reference sites that the composed schema of a type and kind declares. For a type that the store does
   * not declare, they are the common schema's.
   */
  referenceSitesFor(recordType: string | undefined, kind?: string): ReferenceSite[] {
    const isDeclared = recordType !== undefined && this.manifest['record-types'][recordType] !== undefined;
    const key = isDeclared ? cacheKey(recordType, kind) : '';
    let sites = this.sites.get(key);
    if (sites === undefined) {
      sites = [];
      const schema = isDeclared ? this.schemaFor(recordType, kind) : { $ref: getCoreSchemaId('common') };
      collectSites(schema, [], '', this.documents, sites, new Set());
      this.sites.set(key, sites);
    }
    return sites;
  }

  /**
   * Reports whether the store declares the body of a record of the type and kind verbatim: the kind's `verbatim`, else
   * the type's, else `false`.
   */
  isVerbatim(recordType: string | undefined, kind?: string): boolean {
    const settings = recordType === undefined ? undefined : this.manifest['record-types'][recordType];
    const kindSettings = kind === undefined ? undefined : settings?.kinds?.[kind];
    return kindSettings?.verbatim ?? settings?.verbatim ?? false;
  }

  /** Returns the compiled validator of the common schema alone, for a record whose type is not declared. */
  commonValidator(): ValidateFunction {
    return this.validatorFor(undefined);
  }

  /** Returns the compiled validator of the composed schema of a type and kind. */
  validatorFor(recordType: string | undefined, kind?: string): ValidateFunction {
    const key = recordType === undefined ? '' : cacheKey(recordType, kind);
    let validator = this.validators.get(key);
    if (validator === undefined) {
      const schema = recordType === undefined ? { $ref: getCoreSchemaId('common') } : this.schemaFor(recordType, kind);
      validator = this.ajv.compile(schema);
      this.validators.set(key, validator);
    }
    return validator;
  }

  private register(schemaPath: string, schema: JsonSchema): Finding | undefined {
    const ownId = typeof schema['$id'] === 'string' ? schema['$id'] : undefined;
    const id = ownId ?? `memex-store:${this.manifest.id}/${schemaPath}`;
    try {
      this.ajv.addSchema(ownId === undefined ? { ...schema, $id: id } : schema);
      this.ajv.compile({ $ref: id });
    } catch (error) {
      this.ajv.removeSchema(id);
      const message = `The schema is invalid: ${describeError(error)}`;
      return { code: 'schema', severity: 'error', path: schemaPath, message };
    }
    this.idsByPath.set(schemaPath, id);
    this.documents.set(id, ownId === undefined ? { ...schema, $id: id } : schema);
    return undefined;
  }
}

// region | Helpers

function cacheKey(recordType: string, kind: string | undefined): string {
  return `${recordType}\0${kind ?? ''}`;
}

/**
 * Adds the reference sites of a schema node, following `$ref`, the combinators, `properties`, and `items`. `descent`
 * contains the `$ref` targets on the current path, so a recursive schema contributes the sites above its first cycle.
 */
function collectSites(
  node: unknown,
  path: readonly string[],
  baseId: string,
  documents: ReadonlyMap<string, JsonSchema>,
  sites: ReferenceSite[],
  descent: Set<string>,
): void {
  if (!isJsonSchema(node)) return;
  const annotation = node['x-memex-ref'];
  if (isJsonSchema(annotation)) {
    const recordType = annotation['record-type'];
    const kind = annotation['kind'];
    sites.push({
      path,
      target: {
        ...(typeof recordType === 'string' && { recordType }),
        ...(typeof kind === 'string' && { kind }),
      },
    });
    return;
  }
  const reference = node['$ref'];
  if (typeof reference === 'string') {
    const resolved = resolveReference(reference, baseId, documents);
    const target = `${resolved.id}#${resolved.pointer}`;
    if (resolved.schema !== undefined && !descent.has(target)) {
      descent.add(target);
      collectSites(resolved.schema, path, resolved.id, documents, sites, descent);
      descent.delete(target);
    }
  }
  for (const keyword of ['allOf', 'anyOf', 'oneOf']) {
    const branches = node[keyword];
    if (Array.isArray(branches)) {
      for (const branch of branches) collectSites(branch, path, baseId, documents, sites, descent);
    }
  }
  const properties = node['properties'];
  if (isJsonSchema(properties)) {
    for (const [name, property] of Object.entries(properties)) {
      collectSites(property, [...path, name], baseId, documents, sites, descent);
    }
  }
  if (node['items'] !== undefined) collectSites(node['items'], [...path, '*'], baseId, documents, sites, descent);
}

function isJsonSchema(value: unknown): value is JsonSchema {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveReference(
  reference: string,
  baseId: string,
  documents: ReadonlyMap<string, JsonSchema>,
): { id: string; pointer: string; schema: unknown } {
  const hashIndex = reference.indexOf('#');
  const documentPart = hashIndex === -1 ? reference : reference.slice(0, hashIndex);
  const pointer = hashIndex === -1 ? '' : reference.slice(hashIndex + 1);
  const id = documentPart === '' ? baseId : documentPart;
  let schema: unknown = documents.get(id);
  for (const segment of pointer.split('/').slice(1)) {
    schema = isJsonSchema(schema) ? schema[segment.replaceAll('~1', '/').replaceAll('~0', '~')] : undefined;
  }
  return { id, pointer, schema };
}

// endregion | Helpers
