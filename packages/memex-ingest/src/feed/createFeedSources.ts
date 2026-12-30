import type { Source, SourceRead } from '../model/types.ts';
import { compareCodePoints } from '../text/compareCodePoints.ts';
import { parseFeed } from './parseFeed.ts';

/**
 * Parses a feed and returns one `Source` for each source id that it names, in code-point order of the ids. Each
 * source returns the feed's items for its id and its source line's status and cursor; a source without a source line
 * is complete and keeps its previous cursor. The whole feed is validated before this returns.
 */
export function createFeedSources(text: string): Source[] {
  const { items, sourceLines } = parseFeed(text);
  const itemsBySource = Map.groupBy(items, (item) => item.source);
  const linesBySource = new Map(sourceLines.map((line) => [line.source, line]));
  const ids = [...new Set([...itemsBySource.keys(), ...linesBySource.keys()])].toSorted(compareCodePoints);

  return ids.map((id) => {
    const line = linesBySource.get(id);
    const read: SourceRead = {
      status: line?.status ?? 'complete',
      items: itemsBySource.get(id) ?? [],
      ...(line !== undefined && line.cursor !== undefined && { cursor: line.cursor }),
      ...(line?.error !== undefined && { error: line.error }),
    };
    return { id, read: () => Promise.resolve(read) };
  });
}
