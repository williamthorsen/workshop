import os from 'node:os';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { type IngestConfig, readIngestConfig } from '../config/readIngestConfig.ts';
import { acquireStateLock, isProcessRunning, type LockEffects, type LockHolder } from '../lock/acquireStateLock.ts';
import type { Group, Item, Judge, Source, SourceRead, SourceState, Watermark } from '../model/types.ts';
import { readIngestState } from '../state/readIngestState.ts';
import { advanceWatermark, isCovered, isListed, listInWatermark } from '../state/watermark.ts';
import { writeIngestState } from '../state/writeIngestState.ts';
import { groupItems } from './groupItems.ts';
import { isExcludedLabel } from './isExcludedLabel.ts';
import { isExcludedSender } from './isExcludedSender.ts';
import type { ProposalOutcome, RejectionOutcome, WriteOutcome } from './outcomes.ts';

/** What a run needs from the process and the machine; each defaults to the current process's. */
export type IngestEffects = LockEffects;

/** The inputs of one run. */
export interface RunIngestOptions {
  readonly storeDir: string;
  readonly sources: readonly Source[];
  readonly judge: Judge;
  readonly effects?: Partial<IngestEffects>;
}

/** What a run did with one source. */
export interface SourceReport {
  readonly id: string;
  /** `unfinished` when the budget ran out before every group of a complete read was judged. */
  readonly status: 'complete' | 'incomplete' | 'unfinished' | 'unreadable';
  /** The items that the source returned. */
  readonly read: number;
  /** The returned items that the watermark did not cover. */
  readonly new: number;
  /** The new items that the prefilter dropped. */
  readonly excluded: number;
  /** The new items that already have an evidence record, which count as handled. */
  readonly recorded: number;
  /** The new items that reached the judge. */
  readonly judged: number;
  readonly error?: string;
}

/** What a run did, per source and overall. */
export interface IngestReport {
  readonly sources: readonly SourceReport[];
  readonly judgeCalls: number;
  /** Whether the run stopped judging because it had spent its budget. */
  readonly budgetExhausted: boolean;
  /** Whether the run wrote `ingest/state.json`. */
  readonly stateWritten: boolean;
  /** The holder of a stale lock that the run replaced. */
  readonly lockReclaimed?: LockHolder;
  /** The records written, evidence records included, in the order of writing. */
  readonly writes: readonly WriteOutcome[];
  readonly proposals: readonly ProposalOutcome[];
  readonly rejections: readonly RejectionOutcome[];
  /** The records, summed over the groups, that the context's bound left out. */
  readonly contextOmitted: number;
  /** Whether the run wrote its records into a copy of the store and left the store and its state unchanged. */
  readonly dryRun: boolean;
}

/**
 * Runs the ingestion loop over the store at `storeDir`: Under the state's lock, it reads each source, keeps the items
 * that the source's watermark does not cover, drops the items of excluded senders and labels, passes each group's new
 * items to the judge in one call until the config's budget is spent, writes the state, and reports per source. A judge
 * that throws ends the run with its error and leaves the state file unchanged.
 */
export async function runIngest(options: RunIngestOptions): Promise<IngestReport> {
  const effects: IngestEffects = {
    pid: process.pid,
    host: os.hostname(),
    now: () => new Date(),
    isProcessRunning,
    ...options.effects,
  };
  const lock = await acquireStateLock(options.storeDir, effects);
  try {
    const report = await runLocked(options, effects);
    return lock.reclaimed === undefined ? report : { ...report, lockReclaimed: lock.reclaimed };
  } finally {
    await lock.release();
  }
}

// region | Helpers

/** One source's read, with its new items split into those excluded and those to judge. */
interface SourceRun {
  readonly source: Source;
  readonly previous: SourceState | undefined;
  readonly start: Watermark;
  readonly read: SourceRead;
  readonly fresh: readonly Item[];
  readonly excluded: readonly Item[];
}

/** Computes a complete source's next entry, and whether every one of its groups was judged. */
function advanceComplete(
  run: SourceRun,
  judgedGroups: ReadonlySet<Group>,
  groups: readonly Group[],
  now: string,
): { entry: SourceState; finished: boolean } {
  const own = groups.filter((group) => group.source === run.source.id);
  const unjudged = own.filter((group) => !judgedGroups.has(group));
  const handled = [...run.excluded, ...own.filter((group) => judgedGroups.has(group)).flatMap((group) => group.items)];
  const previousCursor = run.previous?.cursor ?? null;

  const boundary = findOldest(unjudged.flatMap((group) => group.items));
  if (boundary === undefined) {
    const cursor = run.read.cursor === undefined ? previousCursor : run.read.cursor;
    return { entry: { cursor, watermark: advanceWatermark(run.start, handled), readAt: now }, finished: true };
  }
  return {
    entry: {
      cursor: previousCursor,
      watermark:
        run.read.exact === true
          ? listInWatermark(run.start, handled)
          : advanceWatermark(run.start, handled, boundary.time),
      readAt: run.previous?.readAt ?? null,
    },
    finished: false,
  };
}

/** Returns the oldest of some items, or `undefined` when there are none. */
function findOldest(items: readonly Item[]): Item | undefined {
  let oldest: Item | undefined;
  for (const item of items) {
    if (oldest === undefined || Date.parse(item.time) < Date.parse(oldest.time)) oldest = item;
  }
  return oldest;
}

/** Reports whether a source's entry lacks a read time, or has one older than the config's age. */
function isReadTimeStale(entry: SourceState | undefined, config: IngestConfig, now: Date): boolean {
  if (entry?.readAt === undefined || entry.readAt === null) return true;
  return now.getTime() - Date.parse(entry.readAt) > config.readTimeMaxAgeMs;
}

/** Reads one source, treating a `read` that throws as an unreadable read. */
async function readSource(source: Source, entry: SourceState | undefined, start: Watermark): Promise<SourceRead> {
  try {
    return await source.read(entry, start);
  } catch (error) {
    return { status: 'unreadable', items: [], error: describeError(error) };
  }
}

/** Runs the loop while the run holds the state's lock. */
async function runLocked(
  options: RunIngestOptions,
  effects: IngestEffects,
): Promise<Omit<IngestReport, 'lockReclaimed'>> {
  const config = await readIngestConfig(options.storeDir);
  const state = await readIngestState(options.storeDir);
  const now = effects.now();

  const runs: SourceRun[] = [];
  for (const source of options.sources) {
    const previous = state[source.id];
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
    runs.push({ source, previous, start, read, fresh, excluded });
  }

  const excludedItems = new Set(runs.flatMap((run) => run.excluded));
  const groups = groupItems(runs.flatMap((run) => run.fresh.filter((item) => !excludedItems.has(item))));
  const judgedGroups = new Set<Group>();
  for (const group of groups) {
    if (judgedGroups.size >= config.budget) break;
    await options.judge.judge({ group, context: [], kinds: [] });
    judgedGroups.add(group);
  }

  const updates: Record<string, SourceState> = {};
  const reports: SourceReport[] = [];
  for (const run of runs) {
    const judged = groups
      .filter((group) => group.source === run.source.id && judgedGroups.has(group))
      .reduce((count, group) => count + group.items.length, 0);
    let status: SourceReport['status'] = run.read.status;
    if (run.read.status === 'complete') {
      const { entry, finished } = advanceComplete(run, judgedGroups, groups, now.toISOString());
      updates[run.source.id] = entry;
      if (!finished) status = 'unfinished';
    }
    reports.push({
      id: run.source.id,
      status,
      read: run.read.status === 'unreadable' ? 0 : run.read.items.length,
      new: run.fresh.length,
      excluded: run.excluded.length,
      recorded: 0,
      judged,
      ...(run.read.error !== undefined && { error: run.read.error }),
    });
  }

  const foundNew = runs.some((run) => run.fresh.length > 0);
  const readTimeStale = runs.some(
    (run) => run.read.status === 'complete' && isReadTimeStale(run.previous, config, now),
  );
  const stateWritten = Object.keys(updates).length > 0 && (foundNew || readTimeStale);
  if (stateWritten) await writeIngestState(options.storeDir, { ...state, ...updates }, effects.pid);

  return {
    sources: reports,
    judgeCalls: judgedGroups.size,
    budgetExhausted: judgedGroups.size < groups.length,
    stateWritten,
    writes: [],
    proposals: [],
    rejections: [],
    contextOmitted: 0,
    dryRun: false,
  };
}

// endregion | Helpers
