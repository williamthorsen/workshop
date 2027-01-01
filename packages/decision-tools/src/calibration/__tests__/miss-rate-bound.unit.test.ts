import { describe, expect, it } from 'vitest';

import { missRateUpperBound } from '../miss-rate-bound.ts';

describe(missRateUpperBound, () => {
  it('equals 1 - 0.05^(1/n) at zero misses', () => {
    expect(missRateUpperBound(0, 16, 0.95)).toBeCloseTo(1 - 0.05 ** (1 / 16), 7);
    expect(missRateUpperBound(0, 16, 0.95)).toBeCloseTo(0.1707, 4);
  });

  it('matches the Clopper–Pearson bound when misses are tolerated', () => {
    expect(missRateUpperBound(1, 20, 0.95)).toBeCloseTo(0.2161, 4);
  });

  it('widens as the confidence rises', () => {
    expect(missRateUpperBound(0, 16, 0.99)).toBeGreaterThan(missRateUpperBound(0, 16, 0.95));
  });
});
