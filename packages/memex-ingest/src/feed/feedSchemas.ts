/** An item line of a feed as the feed spells it. */
export interface RawFeedItem {
  readonly source: string;
  readonly id: string;
  readonly group: string;
  readonly time: string;
  readonly 'occurred-at'?: string;
  readonly sender: string;
  readonly labels: readonly string[];
  readonly text: string;
}

/** A source line of a feed, which states how the fetcher's read of one source went. */
export interface FeedSourceLine {
  readonly source: string;
  readonly status: 'complete' | 'incomplete' | 'unreadable';
  readonly cursor?: string | null;
  readonly error?: string;
}

const NAME = { type: 'string', minLength: 1 } as const;

/** The JSON Schema of a feed's item line. */
export const FEED_ITEM_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['source', 'id', 'group', 'time', 'sender', 'labels', 'text'],
  properties: {
    source: NAME,
    id: NAME,
    group: NAME,
    time: { type: 'string', format: 'date-time' },
    'occurred-at': { type: 'string', anyOf: [{ format: 'date' }, { format: 'date-time' }] },
    sender: { type: 'string' },
    labels: { type: 'array', items: { type: 'string' } },
    text: { type: 'string' },
  },
} as const;

/** The JSON Schema of a feed's source line. */
export const FEED_SOURCE_LINE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['source', 'status'],
  properties: {
    source: NAME,
    status: { enum: ['complete', 'incomplete', 'unreadable'] },
    cursor: { type: ['string', 'null'] },
    error: { type: 'string' },
  },
} as const;
