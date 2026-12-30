import { describe, expect, it } from 'vitest';

import { isExcludedSender } from '../isExcludedSender.ts';

describe(isExcludedSender, () => {
  it('matches an address or a domain on the address part of the sender, ignoring case', () => {
    expect(isExcludedSender('News <News@Example.com>', ['news@example.com'])).toBe(true);
    expect(isExcludedSender('promo@ADS.example', ['@ads.example'])).toBe(true);
    expect(isExcludedSender(' ann@example.com ', ['ann@example.com'])).toBe(true);
  });

  it('does not match a different address, another domain, a subdomain, or a name', () => {
    expect(isExcludedSender('ann@example.com', ['news@example.com'])).toBe(false);
    expect(isExcludedSender('ann@notads.example', ['@ads.example'])).toBe(false);
    expect(isExcludedSender('ann@mail.ads.example', ['@ads.example'])).toBe(false);
    expect(isExcludedSender('news@example.com <ann@example.com>', ['news@example.com'])).toBe(false);
  });
});
