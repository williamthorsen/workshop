/** The keys of `ingest/config.yaml` as the file spells them. */
export interface RawIngestConfig {
  readonly start: string;
  readonly sources?: Readonly<Record<string, RawSourceEntry>>;
  readonly budget: number;
  readonly 'exclude-labels'?: readonly string[];
  readonly 'exclude-senders'?: readonly string[];
  readonly 'read-time-max-age'?: string;
  readonly 'after-commit'?: readonly string[];
  readonly kinds?: readonly RawWritableKind[];
  readonly evidence?: { readonly 'record-type'?: string; readonly kind: string };
  readonly judge?: { readonly model?: string };
  readonly triage?: {
    readonly endpoint: string;
    readonly model: string;
    readonly threshold: number;
    readonly 'max-chars': number;
  };
  readonly context?: {
    readonly 'max-records'?: number;
    readonly 'sender-contact'?: string;
    readonly linked?: readonly RawLinkedRecords[];
  };
}

/** A `sources` entry as the file spells it: a start override, or a Gmail source when it names a `type`. */
export interface RawSourceEntry {
  readonly start?: string;
  readonly type?: 'gmail';
  readonly account?: string;
}

/** A `kinds` entry as the file spells it. */
export interface RawWritableKind {
  readonly 'record-type': string;
  readonly kind?: string;
  readonly actions: readonly ('create' | 'update')[];
  readonly guidance?: string;
}

/** A `context.linked` entry as the file spells it. */
export interface RawLinkedRecords {
  readonly 'record-type': string;
  readonly kind?: string;
  readonly fields?: Readonly<Record<string, string | number | boolean>>;
}

const NAME = { type: 'string', minLength: 1 } as const;

/**
 * The JSON Schema of `ingest/config.yaml`. Every level rejects keys that it does not declare. A run proposes entities
 * rather than creating them, so an `entity` kind cannot allow `create`. A `sources` entry without `type` overrides the
 * start of a feed source, and `type` and `account` each require the other. `triage` asks about the writable kinds, so
 * it requires `kinds`.
 */
export const CONFIG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'budget'],
  dependentRequired: { kinds: ['evidence'], triage: ['kinds'] },
  properties: {
    start: { type: 'string', format: 'date-time' },
    sources: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        additionalProperties: false,
        dependentRequired: { type: ['account'], account: ['type'] },
        properties: {
          start: { type: 'string', format: 'date-time' },
          type: { enum: ['gmail'] },
          // `auth gmail` verifies the address against Google, so the schema checks only its shape.
          account: { type: 'string', pattern: '^[^\\s@]+@[^\\s@]+$' },
        },
      },
    },
    budget: { type: 'integer', minimum: 1 },
    'exclude-labels': { type: 'array', items: { type: 'string', minLength: 1 } },
    'exclude-senders': { type: 'array', items: { type: 'string', minLength: 1 } },
    'read-time-max-age': { type: 'string', pattern: '^[1-9][0-9]*[mhd]$' },
    'after-commit': { type: 'array', minItems: 1, items: NAME },
    kinds: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['record-type', 'actions'],
        properties: {
          'record-type': NAME,
          kind: NAME,
          actions: { type: 'array', minItems: 1, uniqueItems: true, items: { enum: ['create', 'update'] } },
          guidance: { type: 'string' },
        },
        anyOf: [
          { properties: { 'record-type': { not: { const: 'entity' } } } },
          { properties: { actions: { not: { type: 'array', contains: { const: 'create' } } } } },
        ],
      },
    },
    evidence: {
      type: 'object',
      additionalProperties: false,
      required: ['kind'],
      properties: { 'record-type': NAME, kind: NAME },
    },
    judge: {
      type: 'object',
      additionalProperties: false,
      properties: { model: NAME },
    },
    triage: {
      type: 'object',
      additionalProperties: false,
      required: ['endpoint', 'model', 'threshold', 'max-chars'],
      properties: {
        endpoint: { type: 'string', pattern: '^https?://\\S+$' },
        model: NAME,
        threshold: { type: 'number', minimum: 0, maximum: 1 },
        'max-chars': { type: 'integer', minimum: 1 },
      },
    },
    context: {
      type: 'object',
      additionalProperties: false,
      properties: {
        'max-records': { type: 'integer', minimum: 1 },
        'sender-contact': NAME,
        linked: {
          type: 'array',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['record-type'],
            properties: {
              'record-type': NAME,
              kind: NAME,
              fields: {
                type: 'object',
                additionalProperties: { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }] },
              },
            },
          },
        },
      },
    },
  },
} as const;
