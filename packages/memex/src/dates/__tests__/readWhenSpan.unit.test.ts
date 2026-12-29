import { describe, expect, it } from 'vitest';

import { readWhenSpan } from '../readWhenSpan.ts';

describe(readWhenSpan, () => {
  it.each([
    ['2026-03-14T09:30:00Z', '2026-03-14T09:30:00.000Z', '2026-03-14T09:30:00.000Z'],
    ['2026-03-14T09:30:00.250Z', '2026-03-14T09:30:00.250Z', '2026-03-14T09:30:00.250Z'],
    ['2026-03-14', '2026-03-14T00:00:00.000Z', '2026-03-15T00:00:00.000Z'],
    ['2026-03-31', '2026-03-31T00:00:00.000Z', '2026-04-01T00:00:00.000Z'],
    ['2028-02-29', '2028-02-29T00:00:00.000Z', '2028-03-01T00:00:00.000Z'],
    ['2026-03', '2026-03-01T00:00:00.000Z', '2026-04-01T00:00:00.000Z'],
    ['2026-12', '2026-12-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'],
    ['2026', '2026-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z'],
  ])('reads %j as the span from %s up to %s', (value, start, end) => {
    expect(readWhenSpan(value)).toStrictEqual({ start: Date.parse(start), end: Date.parse(end) });
  });

  it.each([
    '2026-02-30',
    '2027-02-29',
    '2026-13',
    '2026-00',
    '2026-03-14T24:00:00Z',
    '2026-03-14T09:30:00',
    '2026-03-14T09:30:00+01:00',
    '26-03-14',
    'soon',
    '',
  ])('rejects %j', (value) => {
    expect(readWhenSpan(value)).toBeUndefined();
  });

  it.each([2026, undefined, null, new Date('2026-03-14')])('rejects the non-string %j', (value) => {
    expect(readWhenSpan(value)).toBeUndefined();
  });
});
