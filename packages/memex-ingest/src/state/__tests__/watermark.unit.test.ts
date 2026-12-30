import { describe, expect, it } from 'vitest';

import type { Watermark } from '../../model/types.ts';
import { advanceWatermark, isCovered, isListed, listInWatermark } from '../watermark.ts';

const START: Watermark = { time: '2026-12-01T00:00:00Z', items: [] };

describe(isCovered, () => {
  it('covers an item earlier than the time, or one that it lists', () => {
    const watermark: Watermark = { time: '2026-12-02T10:00:00Z', items: [{ id: 'a', time: '2026-12-02T10:00:00Z' }] };

    expect(isCovered(watermark, { id: 'old', time: '2026-12-02T09:59:59Z' })).toBe(true);
    expect(isCovered(watermark, { id: 'a', time: '2026-12-02T10:00:00Z' })).toBe(true);
    expect(isCovered(watermark, { id: 'b', time: '2026-12-02T10:00:00Z' })).toBe(false);
    expect(isCovered(watermark, { id: 'c', time: '2026-12-02T10:00:01Z' })).toBe(false);
  });

  it('compares times as instants, whatever their offsets', () => {
    const watermark: Watermark = { time: '2026-12-02T10:00:00Z', items: [] };

    expect(isCovered(watermark, { id: 'a', time: '2026-12-02T10:30:00+01:00' })).toBe(true);
  });
});

describe(advanceWatermark, () => {
  it('moves a finished source to its newest handled item and lists every handled item', () => {
    const watermark = advanceWatermark(START, [
      { id: 'b', time: '2026-12-02T10:00:00Z' },
      { id: 'a', time: '2026-12-02T09:00:00Z' },
      { id: 'c', time: '2026-12-02T10:00:00Z' },
    ]);

    expect(watermark).toStrictEqual({
      time: '2026-12-02T10:00:00Z',
      items: [
        { id: 'a', time: '2026-12-02T09:00:00Z' },
        { id: 'b', time: '2026-12-02T10:00:00Z' },
        { id: 'c', time: '2026-12-02T10:00:00Z' },
      ],
    });
  });

  it('drops, for a finished source, a previous item that is earlier than the new time', () => {
    const previous: Watermark = { time: '2026-12-02T09:00:00Z', items: [{ id: 'p', time: '2026-12-02T09:00:00Z' }] };

    expect(advanceWatermark(previous, [{ id: 'a', time: '2026-12-02T10:00:00Z' }]).items).toStrictEqual([
      { id: 'a', time: '2026-12-02T10:00:00Z' },
    ]);
  });

  it('keeps the previous watermark when nothing was handled', () => {
    const previous: Watermark = { time: '2026-12-02T10:00:00Z', items: [{ id: 'a', time: '2026-12-02T10:00:00Z' }] };

    expect(advanceWatermark(previous, [])).toStrictEqual(previous);
  });

  it('lists only the id and the time of a handled item', () => {
    const item = { id: 'a', time: '2026-12-02T10:00:00Z', text: 'Hello' };

    expect(advanceWatermark(START, [item]).items).toStrictEqual([{ id: 'a', time: '2026-12-02T10:00:00Z' }]);
  });

  it('covers, after a budget stop, everything handled and nothing that was not', () => {
    const handled = [
      { id: 'a1', time: '2026-12-02T08:00:00Z' },
      { id: 'a2', time: '2026-12-02T12:00:00Z' },
      { id: 'x', time: '2026-12-02T10:00:00Z' },
    ];
    const unjudged = [
      { id: 'b1', time: '2026-12-02T10:00:00Z' },
      { id: 'b2', time: '2026-12-02T11:00:00Z' },
    ];

    const watermark = advanceWatermark(START, handled, '2026-12-02T10:00:00Z');

    expect(handled.every((item) => isCovered(watermark, item))).toBe(true);
    expect(unjudged.some((item) => isCovered(watermark, item))).toBe(false);
    expect(watermark.items.map((item) => item.id)).toStrictEqual(['x', 'a2']);
  });

  it('keeps a listed item of the previous watermark that is at or after the boundary', () => {
    const previous: Watermark = { time: '2026-12-02T10:00:00Z', items: [{ id: 'p', time: '2026-12-02T12:00:00Z' }] };

    const watermark = advanceWatermark(previous, [], '2026-12-02T11:00:00Z');

    expect(isCovered(watermark, { id: 'p', time: '2026-12-02T12:00:00Z' })).toBe(true);
  });
});

describe(isListed, () => {
  it('reports a listed id whatever the time, and not an item that is only earlier than the time', () => {
    const watermark: Watermark = { time: '2026-12-02T10:00:00Z', items: [{ id: 'a', time: '2026-12-02T10:00:00Z' }] };

    expect(isListed(watermark, { id: 'a', time: '2026-12-01T00:00:00Z' })).toBe(true);
    expect(isListed(watermark, { id: 'old', time: '2026-12-02T09:00:00Z' })).toBe(false);
  });
});

describe(listInWatermark, () => {
  it('keeps the time and lists every handled item beside the previous ones, older ones included', () => {
    const previous: Watermark = { time: '2026-12-02T10:00:00Z', items: [{ id: 'p', time: '2026-12-02T10:00:00Z' }] };

    expect(
      listInWatermark(previous, [
        { id: 'late', time: '2026-12-02T08:00:00Z' },
        { id: 'p', time: '2026-12-02T10:00:00Z' },
      ]),
    ).toStrictEqual({
      time: '2026-12-02T10:00:00Z',
      items: [
        { id: 'late', time: '2026-12-02T08:00:00Z' },
        { id: 'p', time: '2026-12-02T10:00:00Z' },
      ],
    });
  });
});
