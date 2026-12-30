/** The keys of `ingest/config.yaml` as the file spells them. */
export interface RawIngestConfig {
  readonly start: string;
  readonly sources?: Readonly<Record<string, { readonly start?: string }>>;
  readonly budget: number;
  readonly 'exclude-labels'?: readonly string[];
  readonly 'exclude-senders'?: readonly string[];
  readonly 'read-time-max-age'?: string;
}

/** The JSON Schema of `ingest/config.yaml`. Every level rejects keys that it does not declare. */
export const CONFIG_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['start', 'budget'],
  properties: {
    start: { type: 'string', format: 'date-time' },
    sources: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        additionalProperties: false,
        properties: { start: { type: 'string', format: 'date-time' } },
      },
    },
    budget: { type: 'integer', minimum: 1 },
    'exclude-labels': { type: 'array', items: { type: 'string', minLength: 1 } },
    'exclude-senders': { type: 'array', items: { type: 'string', minLength: 1 } },
    'read-time-max-age': { type: 'string', pattern: '^[1-9][0-9]*[mhd]$' },
  },
} as const;
