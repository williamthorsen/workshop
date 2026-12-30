/** `ingest/state.json` as the file spells it. */
export interface RawIngestState {
  readonly version: 1;
  readonly sources: Readonly<Record<string, RawSourceState>>;
}

/** One source's entry in `ingest/state.json`. */
export interface RawSourceState {
  readonly cursor: string | null;
  readonly watermark: {
    readonly time: string;
    readonly items: readonly { readonly id: string; readonly time: string }[];
  };
  readonly 'read-at': string | null;
}

const DATE_TIME = { type: 'string', format: 'date-time' } as const;

/** The JSON Schema of `ingest/state.json`. */
export const STATE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['version', 'sources'],
  properties: {
    version: { const: 1 },
    sources: {
      type: 'object',
      additionalProperties: {
        type: 'object',
        additionalProperties: false,
        required: ['cursor', 'watermark', 'read-at'],
        properties: {
          cursor: { type: ['string', 'null'] },
          watermark: {
            type: 'object',
            additionalProperties: false,
            required: ['time', 'items'],
            properties: {
              time: DATE_TIME,
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['id', 'time'],
                  properties: { id: { type: 'string', minLength: 1 }, time: DATE_TIME },
                },
              },
            },
          },
          'read-at': { type: ['string', 'null'], format: 'date-time' },
        },
      },
    },
  },
} as const;
