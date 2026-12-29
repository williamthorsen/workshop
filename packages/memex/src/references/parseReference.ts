import { isSlug } from '../ids/deriveSlug.ts';
import { isUlid } from '../ids/ulid-format.ts';

/** A reference to a record: the target's filename stem, with its slug when the target's type has one. */
export interface StemReference {
  readonly form: 'stem';
  readonly slug?: string;
  readonly ulid: string;
}

/** A bare slug, the input form of a frontmatter reference that `create` and `memex store fix` resolve to a stem. */
export interface BareSlugReference {
  readonly form: 'bare-slug';
  readonly slug: string;
}

/** A value read as a reference. */
export type ParsedReference = BareSlugReference | StemReference;

/** Formats a reference as the target's filename stem. */
export function formatReference(ulid: string, slug?: string): string {
  return slug === undefined ? ulid : `${slug}--${ulid}`;
}

/** Reads a value as a reference, or returns `undefined` when it is neither a stem nor a bare slug. */
export function parseReference(value: string): ParsedReference | undefined {
  if (isUlid(value)) return { form: 'stem', ulid: value };
  const separator = value.indexOf('--');
  if (separator === -1) return isSlug(value) ? { form: 'bare-slug', slug: value } : undefined;
  const slug = value.slice(0, separator);
  const ulid = value.slice(separator + 2);
  return isSlug(slug) && isUlid(ulid) ? { form: 'stem', slug, ulid } : undefined;
}
