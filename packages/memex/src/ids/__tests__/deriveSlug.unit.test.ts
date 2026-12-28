import { describe, expect, it } from 'vitest';

import { deriveSlug, isSlug } from '../deriveSlug.ts';

describe(deriveSlug, () => {
  it.each([
    ['Annual report filed for 2026', 'annual-report-filed-for-2026'],
    ['Crème brûlée à la Zoë', 'creme-brulee-a-la-zoe'],
    ['  --Q3 / Q4: "results"!! ', 'q3-q4-results'],
    ['ﬁnal ﬁling', 'final-filing'],
    ['日本語', ''],
  ])('derives %j as %j', (title, slug) => {
    expect(deriveSlug(title)).toBe(slug);
  });

  it('cuts a long title at its last hyphen within 60 characters', () => {
    const slug = deriveSlug('The quick brown fox jumps over the lazy dog and keeps running far away');

    expect(slug).toBe('the-quick-brown-fox-jumps-over-the-lazy-dog-and-keeps');
    expect(slug.length).toBeLessThanOrEqual(60);
  });

  it('cuts a single word longer than 60 characters at 60', () => {
    expect(deriveSlug('a'.repeat(70))).toBe('a'.repeat(60));
  });
});

describe(isSlug, () => {
  it.each(['2026-03-14-annual-filing', 'a', 'x1'])('accepts %j', (value) => {
    expect(isSlug(value)).toBe(true);
  });

  it.each(['', 'Jane', 'a--b', '-a', 'a-', 'a_b', 'a'.repeat(61)])('rejects %j', (value) => {
    expect(isSlug(value)).toBe(false);
  });
});
