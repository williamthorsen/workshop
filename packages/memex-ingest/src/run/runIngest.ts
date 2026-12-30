import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { openStores, type StoreSet } from '@williamthorsen/memex';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { CONFIG_PATH, type IngestConfig, readIngestConfig } from '../config/readIngestConfig.ts';
import { resolveWritableKinds } from '../config/resolveWritableKinds.ts';
import { acquireStateLock, isProcessRunning, type LockEffects, type LockHolder } from '../lock/acquireStateLock.ts';
import type { Action, Group, Item, Judge, Source, SourceRead, SourceState, Watermark } from '../model/types.ts';
import { readIngestState } from '../state/readIngestState.ts';
import { advanceWatermark, isCovered, isListed, listInWatermark } from '../state/watermark.ts';
import { writeIngestState } from '../state/writeIngestState.ts';
import { applyActions } from './applyActions.ts';
import { gatherContext } from './gatherContext.ts';
import { groupItems } from './groupItems.ts';
import { isExcludedLabel } from './isExcludedLabel.ts';
import { isExcludedSender } from './isExcludedSender.ts';
import type { ProposalOutcome, RejectionOutcome, WriteOutcome } from './outcomes.ts';
import { readAddress } from './readAddress.ts';

/** What a run needs from the process and the machine; each defaults to the current process's. */
export type IngestEffects = LockEffects;

/** The inputs of one run. */
export interface RunIngestOptions {
  readonly storeDir: string;
  readonly sources: readonly Source[];
  readonly judge: Judge;
  /** Writes the records into a temporary copy of the store, and leaves the store and its state unchanged. */
  readonly dryRun?: boolean;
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
 * that the source's watermark does not cover, drops the items of excluded senders and labels and those that already
 * have an evidence record, passes each group's new items and context to the judge in one call until the config's
 * budget is spent, applies the judge's actions through memex, writes the state, and reports per source. A run whose
 * config does not list writable kinds does not open the store and writes no records. A judge that throws ends the run
 * with its error and leaves the state file unchanged; the records of the groups before it stay written.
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
  /** The new items that already have an evidence record. */
  readonly recorded: readonly Item[];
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
  const handled = [
    ...run.excluded,
    ...run.recorded,
    ...own.filter((group) => judgedGroups.has(group)).flatMap((group) => group.items),
  ];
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

/**
 * Computes the next entry of each source whose read was complete, treating a group outside `settled` as not judged;
 * the entries of the other sources stay as they are.
 */
function advanceSources(
  runs: readonly SourceRun[],
  settled: ReadonlySet<Group>,
  groups: readonly Group[],
  now: string,
): Map<string, { entry: SourceState; finished: boolean }> {
  const advanced = new Map<string, { entry: SourceState; finished: boolean }>();
  for (const run of runs) {
    if (run.read.status === 'complete') advanced.set(run.source.id, advanceComplete(run, settled, groups, now));
  }
  return advanced;
}

/** Returns the oldest of some items, or `undefined` when there are none. */
function findOldest(items: readonly Item[]): Item | undefined {
  let oldest: Item | undefined;
  for (const item of items) {
    if (oldest === undefined || Date.parse(item.time) < Date.parse(oldest.time)) oldest = item;
  }
  return oldest;
}

/** Reports whether an item already has an evidence record in the opened store. */
function hasEvidence(stores: StoreSet | undefined, item: Item): boolean {
  return stores !== undefined && stores.findByExternalRef(item.source, item.id, 'item').length > 0;
}

/** Reports whether a source's entry lacks a read time, or has one older than the config's age. */
function isReadTimeStale(entry: SourceState | undefined, config: IngestConfig, now: Date): boolean {
  if (entry?.readAt === undefined || entry.readAt === null) return true;
  return now.getTime() - Date.parse(entry.readAt) > config.readTimeMaxAgeMs;
}

/** Proposes an entity for each sender of a group whose address no entity's contact matches. */
function proposeSenders(
  group: Group,
  senders: readonly { readonly address: string; readonly entityIds: readonly string[] }[],
  contactKind: string,
): ProposalOutcome[] {
  return senders
    .filter((sender) => sender.entityIds.length === 0)
    .map((sender) => ({
      origin: 'run',
      source: group.source,
      group: group.id,
      items: group.items
        .filter((item) => readAddress(item.sender).toLowerCase() === sender.address)
        .map((item) => item.id),
      summary: `no entity has the contact ${sender.address}`,
      fields: { 'record-type': 'entity', contacts: [{ kind: contactKind, value: sender.address }] },
    }));
}

/** Reads one source, treating a `read` that throws as an unreadable read. */
async function readSource(source: Source, entry: SourceState | undefined, start: Watermark): Promise<SourceRead> {
  try {
    return await source.read(entry, start);
  } catch (error) {
    return { status: 'unreadable', items: [], error: describeError(error) };
  }
}

/**
 * Reads a source from its watermark and sorts the items that the watermark does not cover into the excluded ones and
 * those that already have an evidence record.
 */
async function readSourceRun(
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

/** Reports a group's proposals, and rejects its other actions, for a run that does not list writable kinds. */
function reportWithoutWrites(
  group: Group,
  actions: readonly Action[],
  proposals: ProposalOutcome[],
  rejections: RejectionOutcome[],
): void {
  for (const action of actions) {
    const where = { source: group.source, group: group.id, items: action.items };
    if (action.action === 'propose') {
      proposals.push({
        origin: 'judge',
        ...where,
        summary: action.summary,
        ...(action.fields !== undefined && { fields: action.fields }),
        ...(action.body !== undefined && { body: action.body }),
      });
    } else {
      rejections.push({
        action: action.action,
        ...where,
        reason: 'ingest/config.yaml does not list any writable kinds',
      });
    }
  }
}

/** Returns the store of a snapshot that the run opened from one directory. */
function requireStore(stores: StoreSet) {
  const [store] = stores.stores;
  if (store === undefined) throw new Error('the run opened no store');
  return store;
}

/** Runs the loop while the run holds the state's lock, against a temporary copy of the store for a dry run. */
async function runLocked(
  options: RunIngestOptions,
  effects: IngestEffects,
): Promise<Omit<IngestReport, 'lockReclaimed'>> {
  const config = await readIngestConfig(options.storeDir);
  const dryRun = options.dryRun === true;
  if (config.kinds.length === 0 || !dryRun) return runOver(options.storeDir, options, effects, config);
  const copy = await fs.mkdtemp(path.join(os.tmpdir(), 'memex-ingest-dry-run-'));
  try {
    await fs.cp(options.storeDir, copy, { recursive: true, filter: (file) => path.basename(file) !== '.git' });
    return await runOver(copy, options, effects, config);
  } finally {
    await fs.rm(copy, { recursive: true, force: true });
  }
}

/** Runs the loop, writing records into the store at `recordsDir` and the state into the store at `storeDir`. */
async function runOver(
  recordsDir: string,
  options: RunIngestOptions,
  effects: IngestEffects,
  config: IngestConfig,
): Promise<Omit<IngestReport, 'lockReclaimed'>> {
  const dryRun = options.dryRun === true;
  const state = await readIngestState(options.storeDir);
  const now = effects.now();
  let stores = config.kinds.length === 0 ? undefined : await openStores([recordsDir]);
  const kinds =
    stores === undefined
      ? []
      : resolveWritableKinds(config, requireStore(stores), path.join(options.storeDir, CONFIG_PATH));

  const runs: SourceRun[] = [];
  for (const source of options.sources) runs.push(await readSourceRun(source, state[source.id], config, stores));

  const handledItems = new Set(runs.flatMap((run) => [...run.excluded, ...run.recorded]));
  const groups = groupItems(runs.flatMap((run) => run.fresh.filter((item) => !handledItems.has(item))));
  const judgedGroups = new Set<Group>();
  const writes: WriteOutcome[] = [];
  const proposals: ProposalOutcome[] = [];
  const rejections: RejectionOutcome[] = [];
  let contextOmitted = 0;
  for (const group of groups) {
    if (judgedGroups.size >= config.budget) break;
    const context =
      stores === undefined ? { records: [], senders: [], omitted: 0 } : gatherContext(stores, group, config.context);
    const actions = await options.judge.judge({ group, context: context.records, kinds });
    judgedGroups.add(group);
    contextOmitted += context.omitted;
    if (stores === undefined || config.evidence === undefined) {
      reportWithoutWrites(group, actions, proposals, rejections);
      continue;
    }
    const applied = await applyActions({
      stores,
      group,
      actions,
      context: context.records,
      kinds,
      evidence: config.evidence,
      now,
    });
    stores = applied.stores;
    writes.push(...applied.writes);
    proposals.push(...applied.proposals);
    rejections.push(...applied.rejections);
    if (applied.writes.some((write) => !write.evidence))
      proposals.push(...proposeSenders(group, context.senders, config.context.senderContact));
  }

  const advanced = advanceSources(runs, judgedGroups, groups, now.toISOString());
  const updates = Object.fromEntries(advanced.entries().map(([id, { entry }]) => [id, entry]));
  const reports: SourceReport[] = [];
  for (const run of runs) {
    const judged = groups
      .filter((group) => group.source === run.source.id && judgedGroups.has(group))
      .reduce((count, group) => count + group.items.length, 0);
    let status: SourceReport['status'] = run.read.status;
    if (advanced.get(run.source.id)?.finished === false) status = 'unfinished';
    reports.push({
      id: run.source.id,
      status,
      read: run.read.status === 'unreadable' ? 0 : run.read.items.length,
      new: run.fresh.length,
      excluded: run.excluded.length,
      recorded: run.recorded.length,
      judged,
      ...(run.read.error !== undefined && { error: run.read.error }),
    });
  }

  const foundNew = runs.some((run) => run.fresh.length > 0);
  const readTimeStale = runs.some(
    (run) => run.read.status === 'complete' && isReadTimeStale(run.previous, config, now),
  );
  const stateWritten = !dryRun && Object.keys(updates).length > 0 && (foundNew || readTimeStale);
  if (stateWritten) await writeIngestState(options.storeDir, { ...state, ...updates }, effects.pid);

  return {
    sources: reports,
    judgeCalls: judgedGroups.size,
    budgetExhausted: judgedGroups.size < groups.length,
    stateWritten,
    writes,
    proposals,
    rejections,
    contextOmitted,
    dryRun,
  };
}

// endregion | Helpers
