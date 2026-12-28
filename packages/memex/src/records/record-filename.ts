import { MAX_SLUG_LENGTH } from '../ids/deriveSlug.ts';

const RECORD_FILENAME_PATTERN = /^(?:([a-z0-9]+(?:-[a-z0-9]+)*)--)?([0-7][0-9A-HJKMNP-TV-Z]{25})\.md$/;

/** The slug and ULID that a record's filename states. */
export interface RecordFilename {
  readonly slug?: string;
  readonly ulid: string;
}

/** Formats a record's filename from its ULID and, for a type with slugs, its slug. */
export function formatRecordFilename(ulid: string, slug?: string): string {
  return slug === undefined ? `${ulid}.md` : `${slug}--${ulid}.md`;
}

/** Reads a filename as a record's `<slug>--<ulid>.md` or `<ulid>.md`, or returns `undefined` when it is neither. */
export function parseRecordFilename(filename: string): RecordFilename | undefined {
  const match = RECORD_FILENAME_PATTERN.exec(filename);
  const ulid = match?.[2];
  if (ulid === undefined) return undefined;
  const slug = match?.[1];
  if (slug === undefined) return { ulid };
  return slug.length > MAX_SLUG_LENGTH ? undefined : { slug, ulid };
}
