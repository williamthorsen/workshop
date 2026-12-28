/** The longest slug that the format allows. */
export const MAX_SLUG_LENGTH = 60;

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * Derives a record's slug from its title by the format's rule: Unicode NFKD, combining marks removed, lowercase, each
 * run of other characters replaced by one hyphen, hyphens trimmed, and the result cut at its last hyphen within 60
 * characters. A single word longer than 60 characters is cut at 60. A title without any ASCII letter or digit yields
 * an empty string, which is not a slug.
 */
export function deriveSlug(title: string): string {
  const hyphenated = title
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');
  if (hyphenated.length <= MAX_SLUG_LENGTH) return hyphenated;
  const lastHyphen = hyphenated.lastIndexOf('-', MAX_SLUG_LENGTH);
  return hyphenated.slice(0, lastHyphen > 0 ? lastHyphen : MAX_SLUG_LENGTH);
}

/** Reports whether the value is a slug: groups of lowercase ASCII letters and digits joined by single hyphens. */
export function isSlug(value: string): boolean {
  return value.length <= MAX_SLUG_LENGTH && SLUG_PATTERN.test(value);
}
