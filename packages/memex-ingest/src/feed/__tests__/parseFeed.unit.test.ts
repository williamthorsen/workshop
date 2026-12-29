import { describe, expect, it } from 'vitest';

import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import { FeedError, parseFeed } from '../parseFeed.ts';

describe(parseFeed, () => {
  it('separates items from source lines and skips blank lines', () => {
    const text = `${renderFeed([
      buildFeedItem({ 'occurred-at': '2026-11-30' }),
      { source: 'mail', status: 'incomplete', cursor: 'h42', error: 'rate limited' },
    ])}\n\n`;

    expect(parseFeed(text)).toStrictEqual({
      items: [
        {
          source: 'mail',
          id: 'm1',
          group: 't1',
          time: '2026-12-02T10:00:00Z',
          occurredAt: '2026-11-30',
          sender: 'Ann <ann@example.com>',
          labels: [],
          text: 'Hello',
        },
      ],
      sourceLines: [{ source: 'mail', status: 'incomplete', cursor: 'h42', error: 'rate limited' }],
    });
  });

  it.each([
    ['a line that is not JSON', 'not json', 'is not JSON'],
    ['an item without a group', renderFeed([buildFeedItem({ group: undefined })]), "required property 'group'"],
    ['an item time without an offset', renderFeed([buildFeedItem({ time: '2026-12-02T10:00:00' })]), '/time'],
    ['an unknown item key', renderFeed([buildFeedItem({ thread: 't1' })]), '(thread)'],
    ['an unknown status', renderFeed([{ source: 'mail', status: 'partial' }]), '/status'],
    ['a second item with the same id', renderFeed([buildFeedItem(), buildFeedItem()]), 'a second item m1 of mail'],
    [
      'a second source line for one source',
      renderFeed([
        { source: 'mail', status: 'complete' },
        { source: 'mail', status: 'complete' },
      ]),
      'a second source line for mail',
    ],
  ])('rejects %s', (_label, text, violation) => {
    expect(() => parseFeed(text)).toThrow(FeedError);
    expect(() => parseFeed(text)).toThrow(violation);
  });

  it('names the 1-based line number of the invalid line', () => {
    const text = `${renderFeed([buildFeedItem()])}\n${renderFeed([buildFeedItem({ id: 'm2', time: 'soon' })])}`;

    expect(() => parseFeed(text)).toThrow(expect.objectContaining({ line: 3 }));
  });

  it('accepts the same item id in two sources', () => {
    const text = renderFeed([buildFeedItem(), buildFeedItem({ source: 'chat' })]);

    expect(parseFeed(text).items).toHaveLength(2);
  });
});
