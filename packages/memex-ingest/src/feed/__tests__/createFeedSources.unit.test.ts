import { describe, expect, it } from 'vitest';

import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import { createFeedSources } from '../createFeedSources.ts';
import { FeedError } from '../parseFeed.ts';

const START = { time: '2026-12-01T00:00:00Z', items: [] };

describe(createFeedSources, () => {
  it('returns one source per source id, in code-point order', async () => {
    const sources = createFeedSources(
      renderFeed([
        buildFeedItem({ source: 'mail', id: 'm1' }),
        buildFeedItem({ source: 'chat', id: 'c1' }),
        buildFeedItem({ source: 'mail', id: 'm2' }),
        { source: 'calendar', status: 'unreadable', error: 'token expired' },
      ]),
    );

    expect(sources.map((source) => source.id)).toStrictEqual(['calendar', 'chat', 'mail']);
    const reads = await Promise.all(sources.map((source) => source.read(undefined, START)));
    expect(reads).toStrictEqual([
      { status: 'unreadable', items: [], error: 'token expired' },
      { status: 'complete', items: [expect.objectContaining({ id: 'c1' })] },
      { status: 'complete', items: [expect.objectContaining({ id: 'm1' }), expect.objectContaining({ id: 'm2' })] },
    ]);
  });

  it("passes on the source line's cursor, including a null that clears it", async () => {
    const [kept, cleared, moved] = await Promise.all(
      createFeedSources(
        renderFeed([
          { source: 'a', status: 'complete' },
          { source: 'b', status: 'complete', cursor: null },
          { source: 'c', status: 'complete', cursor: 'h9' },
        ]),
      ).map((source) => source.read(undefined, START)),
    );

    expect(kept).not.toHaveProperty('cursor');
    expect(cleared).toHaveProperty('cursor', null);
    expect(moved).toHaveProperty('cursor', 'h9');
  });

  it('rejects an invalid feed before returning any source', () => {
    expect(() => createFeedSources(renderFeed([buildFeedItem(), { source: 'mail' }]))).toThrow(FeedError);
  });
});
