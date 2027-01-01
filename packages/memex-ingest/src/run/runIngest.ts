import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { openStores, type StoreSet } from '@williamthorsen/memex';
import { describeError } from '@williamthorsen/toolbelt.errors';

import { buildExample } from '../calibration/buildExample.ts';
import type { ExamplesOptions } from '../calibration/types.ts';
import type { CommandRunner } from '../commit/CommandRunner.ts';
import type { Committer } from '../commit/Committer.ts';
import { createCommandRunner } from '../commit/createCommandRunner.ts';
import { createGitCommitter } from '../commit/createGitCommitter.ts';
import { IngestCommitError } from '../commit/IngestCommitError.ts';
import { CONFIG_PATH, type IngestConfig, readIngestConfig } from '../config/readIngestConfig.ts';
import { resolveWritableKinds } from '../config/resolveWritableKinds.ts';
import { JudgeOutputError } from '../judge/JudgeOutputError.ts';
import { acquireStateLock, isProcessRunning, type LockEffects, type LockHolder } from '../lock/acquireStateLock.ts';
import type { Action, Group, Judge, JudgeRequest, Source, SourceState, Triage } from '../model/types.ts';
import { readIngestState, readIngestStateText, STATE_PATH } from '../state/readIngestState.ts';
import { restoreIngestStateText, serializeIngestState, writeIngestState } from '../state/writeIngestState.ts';
import { advanceSources, collectEntries } from './advanceSources.ts';
import { applyGroup } from './applyGroup.ts';
import { describeAfterCommitFailure } from './describeAfterCommitFailure.ts';
import { gatherContext } from './gatherContext.ts';
import { groupItems } from './groupItems.ts';
import type {
  CommitOutcome,
  JudgmentFailureOutcome,
  ProposalOutcome,
  RejectionOutcome,
  RestorationOutcome,
  TriageFailureOutcome,
  TriageSkipOutcome,
  WriteOutcome,
} from './outcomes.ts';
import { readAddress } from './readAddress.ts';
import { readSourceRun, type SourceRun } from './readSourceRun.ts';
import { triageGroup } from './triageGroup.ts';

/** What a run needs from the process and the machine; each defaults to the current process's. */
export interface IngestEffects extends LockEffects {
  /** The store's version control, by default git in the store's directory. */
  readonly committer?: Committer;
  /** Runs the config's `after-commit` command, by default through `execFile` with a limit of 10 minutes. */
  readonly commandRunner?: CommandRunner;
}

/** The inputs of one run. */
export interface RunIngestOptions {
  readonly storeDir: string;
  readonly sources: readonly Source[];
  readonly judge: Judge;
  /** Scores each group before the judge, and skips a group whose score is below the threshold. */
  readonly triage?: TriageOptions;
  /**
   * Records a calibration example for each group that the judge judges, and turns the triage off, so that the examples
   * include the groups that a triage would skip.
   */
  readonly examples?: ExamplesOptions;
  /** The most judge calls that the run makes, in place of the config's `budget`. */
  readonly budget?: number;
  /** Writes the records into a temporary copy of the store, and leaves the store and its state unchanged. */
  readonly dryRun?: boolean;
  readonly effects?: Partial<IngestEffects>;
}

/** The triage of a run, with the model and threshold that the report names. */
export interface TriageOptions {
  readonly triage: Triage;
  /** The decision model against which `threshold` was calibrated. */
  readonly model: string;
  /** The score below which a group is skipped. */
  readonly threshold: number;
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
  /** The commits that the run made, in order. */
  readonly commits: readonly CommitOutcome[];
  /** The groups whose files failed validation and were returned to their state before the group. */
  readonly restorations: readonly RestorationOutcome[];
  /** The groups whose judgment returned output that is not a valid list of actions, left unhandled. */
  readonly judgeFailures: readonly JudgmentFailureOutcome[];
  /** The model and threshold of the run's triage; absent when the run did not triage. */
  readonly triage?: { readonly model: string; readonly threshold: number };
  /** The groups that the triage skipped, each with its score. */
  readonly triageSkips: readonly TriageSkipOutcome[];
  /** The groups that the triage could not score, which the run judged instead. */
  readonly triageFailures: readonly TriageFailureOutcome[];
  /** The records, summed over the groups, that the context's bound left out. */
  readonly contextOmitted: number;
  /** Whether the run wrote its records into a copy of the store and left the store and its state unchanged. */
  readonly dryRun: boolean;
}

/**
 * Runs the ingestion loop over the store at `storeDir`: Under the state's lock, it reads each source, keeps the items
 * that the source's watermark does not cover, drops the items of excluded senders and labels and those that already
 * have an evidence record, settles without judging each group that the triage scores below its threshold, passes each
 * other group's new items and context to the judge in one call until the config's budget is spent, applies the judge's
 * actions through memex, commits each group that wrote records with the state as advanced through it, runs the config's
 * `after-commit` command after each commit, and reports per source. It refuses a store outside a git work tree or a
 * state file with uncommitted changes, rejects an update to a record file with uncommitted changes, restores a group
 * whose files fail validation, and reports a group whose judge throws a `JudgeOutputError`, leaving it unhandled. A run
 * whose config does not list writable kinds does not open the store and writes no records. Any other error from the
 * judge, a commit that fails, or an `after-commit` command that fails ends the run with its error, leaving the groups
 * before it committed. With `examples`, the run does not triage, and records each judged group's calibration example
 * before it applies the group's actions.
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

/** Reports what the run did with each source, marking a complete one whose groups were not all settled as unfinished. */
function buildSourceReports(
  runs: readonly SourceRun[],
  groups: readonly Group[],
  judgedGroups: ReadonlySet<Group>,
  advanced: ReadonlyMap<string, { finished: boolean }>,
): SourceReport[] {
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
  return reports;
}

/** Gathers a group's context, which is empty for a run that does not open the store. */
function gatherGroupContext(stores: StoreSet | undefined, group: Group, config: IngestConfig) {
  return stores === undefined ? { records: [], senders: [], omitted: 0 } : gatherContext(stores, group, config.context);
}

/** Reports whether a source's entry lacks a read time, or has one older than the config's age. */
function isReadTimeStale(entry: SourceState | undefined, config: IngestConfig, now: Date): boolean {
  if (entry?.readAt === undefined || entry.readAt === null) return true;
  return now.getTime() - Date.parse(entry.readAt) > config.readTimeMaxAgeMs;
}

/** Calls the judge for one group, returning a judgment failure in place of its actions when its output is invalid. */
async function judgeGroup(
  judge: Judge,
  group: Group,
  context: JudgeRequest['context'],
  kinds: JudgeRequest['kinds'],
): Promise<{ readonly actions: readonly Action[] } | { readonly failure: JudgmentFailureOutcome }> {
  try {
    return { actions: await judge.judge({ group, context, kinds }) };
  } catch (error) {
    if (!(error instanceof JudgeOutputError)) throw error;
    const items = group.items.map((item) => item.id);
    return { failure: { source: group.source, group: group.id, items, reason: error.message } };
  }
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

/** Records the calibration example of a judged group, for a run with `examples`. */
async function recordExample(
  examples: ExamplesOptions | undefined,
  request: JudgeRequest,
  actions: readonly Action[],
): Promise<void> {
  if (examples === undefined) return;
  await examples.record(buildExample(request.group, request.context, request.kinds, actions, examples.maxChars));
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

/** Returns the most judge calls that the run makes: the option's, or else the config's. */
function resolveBudget(options: RunIngestOptions, config: IngestConfig): number {
  return options.budget ?? config.budget;
}

/** Returns the run's triage, which a run with `examples` does not have. */
function resolveTriage(options: RunIngestOptions): TriageOptions | undefined {
  return options.examples === undefined ? options.triage : undefined;
}

/** Runs the loop while the run holds the state's lock, against a temporary copy of the store for a dry run. */
async function runLocked(
  options: RunIngestOptions,
  effects: IngestEffects,
): Promise<Omit<IngestReport, 'lockReclaimed'>> {
  const committer = effects.committer ?? createGitCommitter(options.storeDir);
  if (!(await committer.isWorkTree())) {
    throw new IngestCommitError(
      `${options.storeDir} is not in a git work tree; a run commits its records and its state to the store's repository`,
    );
  }
  if ((await committer.changedPaths([STATE_PATH])).length > 0) {
    throw new IngestCommitError(`${STATE_PATH} has uncommitted changes; commit or discard them before a run`);
  }
  const config = await readIngestConfig(options.storeDir);
  const dryRun = options.dryRun === true;
  if (config.kinds.length === 0 || !dryRun) return runOver(options.storeDir, options, committer, effects, config);
  const copy = await fs.mkdtemp(path.join(os.tmpdir(), 'memex-ingest-dry-run-'));
  try {
    await fs.cp(options.storeDir, copy, { recursive: true, filter: (file) => path.basename(file) !== '.git' });
    return await runOver(copy, options, committer, effects, config);
  } finally {
    await fs.rm(copy, { recursive: true, force: true });
  }
}

/**
 * Runs the loop, writing records into the store at `recordsDir` and the state into the store at `storeDir`, and,
 * outside a dry run, commits each group that wrote records with the state as advanced through it.
 */
async function runOver(
  recordsDir: string,
  options: RunIngestOptions,
  committer: Committer,
  effects: IngestEffects,
  config: IngestConfig,
): Promise<Omit<IngestReport, 'lockReclaimed'>> {
  const dryRun = options.dryRun === true;
  const triage = resolveTriage(options);
  const budget = resolveBudget(options, config);
  const runner = effects.commandRunner ?? createCommandRunner();
  const state = await readIngestState(options.storeDir);
  let committedState = await readIngestStateText(options.storeDir);
  const now = effects.now();
  const nowText = now.toISOString();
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
  const settledGroups = new Set<Group>();
  const writes: WriteOutcome[] = [];
  const proposals: ProposalOutcome[] = [];
  const rejections: RejectionOutcome[] = [];
  const commits: CommitOutcome[] = [];
  const restorations: RestorationOutcome[] = [];
  const judgeFailures: JudgmentFailureOutcome[] = [];
  const triageSkips: TriageSkipOutcome[] = [];
  const triageFailures: TriageFailureOutcome[] = [];
  let contextOmitted = 0;
  let budgetExhausted = false;

  /** Writes the state, commits it with the files, and on failure restores the files and the state and throws. */
  async function commitState(
    files: readonly string[],
    message: string,
    onFailure: () => Promise<void>,
  ): Promise<string> {
    const next = { ...state, ...collectEntries(advanceSources(runs, settledGroups, groups, nowText)) };
    const text = serializeIngestState(next);
    await writeIngestState(options.storeDir, next, effects.pid);
    let hash: string;
    try {
      hash = await committer.commit([...files, STATE_PATH], message);
      committedState = text;
    } catch (error) {
      await onFailure();
      await restoreIngestStateText(options.storeDir, committedState);
      throw new IngestCommitError(`${message}: the commit failed: ${describeError(error)}`, { cause: error });
    }
    if (config.afterCommit !== undefined) {
      const outcome = await runner.run(config.afterCommit, options.storeDir);
      if (outcome.status !== 'exited' || outcome.code !== 0) {
        throw new IngestCommitError(describeAfterCommitFailure(message, config.afterCommit, outcome, hash));
      }
    }
    return hash;
  }

  for (const group of groups) {
    if (judgedGroups.size >= budget) {
      budgetExhausted = true;
      break;
    }
    const context = gatherGroupContext(stores, group, config);
    contextOmitted += context.omitted;
    const request = { group, context: context.records, kinds };
    if (await triageGroup(triage, request, { skips: triageSkips, failures: triageFailures })) {
      settledGroups.add(group);
      continue;
    }
    const judgment = await judgeGroup(options.judge, group, context.records, kinds);
    judgedGroups.add(group);
    if ('failure' in judgment) {
      judgeFailures.push(judgment.failure);
      continue;
    }
    const { actions } = judgment;
    await recordExample(options.examples, request, actions);
    if (stores === undefined || config.evidence === undefined) {
      reportWithoutWrites(group, actions, proposals, rejections);
      settledGroups.add(group);
      continue;
    }

    const applied = await applyGroup({
      recordsDir,
      committer,
      stores,
      group,
      actions,
      context: context.records,
      kinds,
      evidence: config.evidence,
      now,
    });
    proposals.push(...applied.proposals);
    rejections.push(...applied.rejections);
    if (applied.restoration !== undefined) {
      restorations.push(applied.restoration);
      continue;
    }

    stores = applied.stores;
    writes.push(...applied.writes);
    settledGroups.add(group);
    const records = applied.writes.filter((write) => !write.evidence).length;
    if (records > 0) proposals.push(...proposeSenders(group, context.senders, config.context.senderContact));
    if (dryRun || applied.writes.length === 0) continue;

    const files = applied.writes.map((write) => write.path);
    const message = `memex-ingest: ${records} ${records === 1 ? 'record' : 'records'} from ${group.source} group ${group.id}`;
    const hash = await commitState(files, message, applied.restore);
    commits.push({ hash, source: group.source, group: group.id, paths: [...files, STATE_PATH] });
  }

  const advanced = advanceSources(runs, settledGroups, groups, nowText);
  const updates = collectEntries(advanced);
  const reports = buildSourceReports(runs, groups, judgedGroups, advanced);

  const stateWritten = !dryRun && shouldWriteState(runs, updates, config, now);
  if (stateWritten && serializeIngestState({ ...state, ...updates }) !== committedState) {
    const message = 'memex-ingest: advance state';
    commits.push({ hash: await commitState([], message, () => Promise.resolve()), paths: [STATE_PATH] });
  }

  return {
    sources: reports,
    judgeCalls: judgedGroups.size,
    budgetExhausted,
    stateWritten,
    writes,
    proposals,
    rejections,
    commits,
    restorations,
    judgeFailures,
    ...(triage !== undefined && {
      triage: { model: triage.model, threshold: triage.threshold },
    }),
    triageSkips,
    triageFailures,
    contextOmitted,
    dryRun,
  };
}

/**
 * Reports whether a run writes the state: when a complete read advanced an entry, and the run found new items or a
 * read time is older than the config's age.
 */
function shouldWriteState(
  runs: readonly SourceRun[],
  updates: Readonly<Record<string, SourceState>>,
  config: IngestConfig,
  now: Date,
): boolean {
  if (Object.keys(updates).length === 0) return false;
  return runs.some(
    (run) => run.fresh.length > 0 || (run.read.status === 'complete' && isReadTimeStale(run.previous, config, now)),
  );
}

// endregion | Helpers
