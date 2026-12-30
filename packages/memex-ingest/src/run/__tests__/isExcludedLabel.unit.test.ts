import { describe, expect, it } from 'vitest';

import { isExcludedLabel } from '../isExcludedLabel.ts';

describe(isExcludedLabel, () => {
  it('matches when any label equals a pattern, ignoring case', () => {
    expect(isExcludedLabel(['INBOX', 'CATEGORY_PROMOTIONS'], ['category_promotions'])).toBe(true);
    expect(isExcludedLabel(['Receipts/Shops'], ['receipts/shops'])).toBe(true);
  });

  it('does not match a label that only contains a pattern, or an item without labels', () => {
    expect(isExcludedLabel(['Receipts/Shops'], ['Receipts'])).toBe(false);
    expect(isExcludedLabel([], ['INBOX'])).toBe(false);
  });
});
