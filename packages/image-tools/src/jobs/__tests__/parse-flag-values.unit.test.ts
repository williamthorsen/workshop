import { describe, expect, it } from 'vitest';

import { MAX_SEED, parseDuration, parseSeed, parseSize } from '../parse-flag-values.ts';

describe(parseDuration, () => {
  it.each([
    ['45s', 45_000],
    ['30m', 1_800_000],
    ['12h', 43_200_000],
    ['7d', 604_800_000],
  ])('reads %s', (raw, milliseconds) => {
    expect(parseDuration(raw)).toBe(milliseconds);
  });

  it.each([['0d'], ['1.5h'], ['7'], ['7w'], ['d'], ['-1d'], ['07d'], ['']])('rejects %o, naming the form', (raw) => {
    expect(() => parseDuration(raw)).toThrow(`a duration is a whole number and s, m, h, or d, such as 7d, not ${raw}`);
  });
});

describe(parseSeed, () => {
  it.each([['0'], ['42'], [String(MAX_SEED)]])('accepts %s', (raw) => {
    expect(parseSeed(raw)).toBe(Number(raw));
  });

  it.each([['-1'], ['1.5'], ['abc'], [''], [String(MAX_SEED + 1)]])('rejects %o, naming the range', (raw) => {
    expect(() => parseSeed(raw)).toThrow(`a seed is an integer from 0 to ${MAX_SEED}, not ${raw}`);
  });
});

describe(parseSize, () => {
  it('reads WIDTHxHEIGHT', () => {
    expect(parseSize('1024x768')).toStrictEqual({ height: 768, width: 1024 });
  });

  it.each([['1000x768'], ['0x768'], ['1024'], ['1024X768'], ['-32x32']])('rejects %o, naming the form', (raw) => {
    expect(() => parseSize(raw)).toThrow('a size is WIDTHxHEIGHT in positive multiples of 32');
  });
});
