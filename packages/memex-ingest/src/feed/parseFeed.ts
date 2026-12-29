import type { Item } from '../model/types.ts';
import { createValidator, formatValidationErrors } from '../schemas/createValidator.ts';
import { FEED_ITEM_SCHEMA, FEED_SOURCE_LINE_SCHEMA, type FeedSourceLine, type RawFeedItem } from './feedSchemas.ts';

/** The items and the source lines of a feed, each in the feed's order. */
export interface ParsedFeed {
  readonly items: readonly Item[];
  readonly sourceLines: readonly FeedSourceLine[];
}

/** A feed line that is not valid, which rejects the whole feed. */
export class FeedError extends Error {
  override readonly name = 'FeedError';

  constructor(
    /** The 1-based number of the offending line. */
    readonly line: number,
    readonly violations: readonly string[],
  ) {
    super(`feed line ${line} is invalid: ${violations.join('; ')}`);
  }
}

/**
 * Parses a JSON Lines feed, in which a line with `status` is a source line and any other line is an item. Blank lines
 * are skipped. A duplicate item or source line, or any invalid line, throws a `FeedError`.
 */
export function parseFeed(text: string): ParsedFeed {
  const items: Item[] = [];
  const sourceLines: FeedSourceLine[] = [];
  const itemKeys = new Set<string>();
  const sourceIds = new Set<string>();

  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '') continue;
    const number = index + 1;
    const value = parseJson(line, number);

    if (isObject(value) && Object.hasOwn(value, 'status')) {
      if (!validateSourceLine(value)) throw new FeedError(number, formatValidationErrors(validateSourceLine.errors));
      if (sourceIds.has(value.source)) throw new FeedError(number, [`a second source line for ${value.source}`]);
      sourceIds.add(value.source);
      sourceLines.push(value);
      continue;
    }

    if (!validateItem(value)) throw new FeedError(number, formatValidationErrors(validateItem.errors));
    const key = JSON.stringify([value.source, value.id]);
    if (itemKeys.has(key)) throw new FeedError(number, [`a second item ${value.id} of ${value.source}`]);
    itemKeys.add(key);
    items.push(toItem(value));
  }

  return { items, sourceLines };
}

// region | Helpers

/** Reports whether a value is a plain object rather than an array or a primitive. */
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Parses one line as JSON, reporting a failure against its line number. */
function parseJson(line: string, number: number): unknown {
  try {
    return JSON.parse(line);
  } catch {
    throw new FeedError(number, ['is not JSON']);
  }
}

/** Converts a validated item line to an `Item`. */
function toItem(raw: RawFeedItem): Item {
  const { 'occurred-at': occurredAt, ...rest } = raw;
  return occurredAt === undefined ? rest : { ...rest, occurredAt };
}

const validator = createValidator();
const validateItem = validator.compile<RawFeedItem>(FEED_ITEM_SCHEMA);
const validateSourceLine = validator.compile<FeedSourceLine>(FEED_SOURCE_LINE_SCHEMA);

// endregion | Helpers
