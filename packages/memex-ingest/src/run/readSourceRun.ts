import type { StoreSet } from '@williamthorsen/memex';
import { describeError } from '@williamthorsen/toolbelt.errors';

import type { IngestConfig } from '../config/readIngestConfig.ts';
import type { Item, Source, SourceRead, SourceState, Watermark } from '../model/types.ts';
import { isCovered, isListed } from '../state/watermark.ts';
import { isExcludedLabel } from './isExcludedLabel.ts';
import { isExcludedSender } from './isExcludedSender.ts';

/** One source's read, with its new items split into those excluded and those to judge. */
export interface SourceRun {
  readonly source: Source;
  readonly previous: SourceState | undefined;
  readonly start: Watermark;
  readonly read: SourceRead;
  readonly fresh: readonly Item[];
  readonly excluded: readonly Item[];
  /** The new items that already have an evidence record. */
  readonly recorded: readonly Item[];
}

/**
 * Reads a source from its watermark and sorts the items that the watermark does not cover into the excluded ones and
 * those that already have an evidence record.
 */
export async function readSourceRun(
  source: Source,
  previous: SourceState | undefined,
  config: IngestConfig,
  stores: StoreSet | undefined,
): Promise<SourceRun> {
  const start: Watermark = previous?.watermark ?? {
    time: config.sources[source.id]?.start ?? config.start,
    items: [],
  };
  const read = await readSource(source, previous, start);
  const returned = read.status === 'unreadable' ? [] : read.items;
  const fresh = returned.filter((item) => (read.exact === true ? !isListed(start, item) : !isCovered(start, item)));
  const excluded = fresh.filter(
    (item) =>
      isExcludedSender(item.sender, config.excludeSenders) || isExcludedLabel(item.labels, config.excludeLabels),
  );
  const recorded = fresh.filter((item) => !excluded.includes(item) && hasEvidence(stores, item));
  return { source, previous, start, read, fresh, excluded, recorded };
}

// region | Helpers

/** Reports whether an item already has an evidence record in the opened store. */
function hasEvidence(stores: StoreSet | undefined, item: Item): boolean {
  return stores !== undefined && stores.findByExternalRef(item.source, item.id, 'item').length > 0;
}

/** Reads one source, treating a `read` that throws as an unreadable read. */
async function readSource(source: Source, entry: SourceState | undefined, start: Watermark): Promise<SourceRead> {
  try {
    return await source.read(entry, start);
  } catch (error) {
    return { status: 'unreadable', items: [], error: describeError(error) };
  }
}

// endregion | Helpers
