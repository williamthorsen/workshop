import { describe, expect, it } from 'vitest';

import { parseDuration } from '../parseDuration.ts';

describe(parseDuration, () => {
  it('reads minutes, hours, and days', () => {
    expect(parseDuration('30m')).toBe(1_800_000);
    expect(parseDuration('12h')).toBe(43_200_000);
    expect(parseDuration('2d')).toBe(172_800_000);
  });

  it.each(['', '0d', '1w', '1.5h', 'h', '01h'])('rejects %j', (text) => {
    expect(parseDuration(text)).toBeUndefined();
  });
});
