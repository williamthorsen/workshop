import type { Finding, StoreSet } from '@williamthorsen/memex';

import type { Committer } from '../commit/Committer.ts';
import type { Action, Group } from '../model/types.ts';
import { applyActions, type ApplyActionsInput } from './applyActions.ts';
import { restoreFiles, snapshotFiles } from './group-files.ts';
import type { ProposalOutcome, RejectionOutcome, RestorationOutcome, WriteOutcome } from './outcomes.ts';

/** What applying one group's actions under the run's guards needs. */
export interface ApplyGroupInput extends ApplyActionsInput {
  /** The directory of the store into which the records are written, a temporary copy in a dry run. */
  readonly recordsDir: string;
  readonly committer: Committer;
}

/** What applying one group's actions did, with a way to return its files to their state before it. */
export interface ApplyGroupResult {
  /** The snapshot that includes the group's writes, or the input's snapshot when the group was restored. */
  readonly stores: StoreSet;
  /** The group's writes; none when the group was restored. */
  readonly writes: readonly WriteOutcome[];
  readonly proposals: readonly ProposalOutcome[];
  readonly rejections: readonly RejectionOutcome[];
  /** Set when the group's files failed validation and were restored. */
  readonly restoration?: RestorationOutcome;
  /** Returns the group's files to their state before its writes. */
  readonly restore: () => Promise<void>;
}

/**
 * Applies a group's actions through `applyActions` after rejecting each `update` whose record file has uncommitted
 * changes, then validates the store, and restores the group's files when an error finding names one of them.
 */
export async function applyGroup(input: ApplyGroupInput): Promise<ApplyGroupResult> {
  const { committer, group, recordsDir, stores } = input;
  const guarded = await refuseChangedTargets(group, input.actions, stores, committer);
  const snapshot = await snapshotFiles(recordsDir, guarded.targets);
  const applied = await applyActions({ ...input, actions: guarded.actions });
  const rejections = [...guarded.rejections, ...applied.rejections];
  const findings = await findOwnErrors(applied.stores, applied.writes);
  if (findings.length === 0) return { ...applied, rejections, restore };

  await restore();
  const restoration: RestorationOutcome = {
    source: group.source,
    group: group.id,
    items: group.items.map((item) => item.id),
    findings: findings.map((finding) => `${finding.path}: ${finding.message}`),
  };
  return { stores, writes: [], proposals: applied.proposals, rejections, restoration, restore };

  /** Returns the group's files to their state before its writes. */
  async function restore(): Promise<void> {
    await restoreFiles(recordsDir, applied.writes, snapshot);
  }
}

// region | Helpers

/** Returns memex's error findings on the files that a group wrote, which make the run restore the group. */
async function findOwnErrors(stores: StoreSet, writes: readonly WriteOutcome[]): Promise<Finding[]> {
  if (writes.length === 0) return [];
  const files = new Set(writes.map((write) => write.path));
  return (await stores.validate()).filter((finding) => finding.severity === 'error' && files.has(finding.path));
}

/**
 * Removes from a group's actions each `update` whose record file has uncommitted changes, rejecting it, and returns
 * the files of the updates that remain.
 */
async function refuseChangedTargets(
  group: Group,
  actions: readonly Action[],
  stores: StoreSet,
  committer: Committer,
): Promise<{ actions: Action[]; rejections: RejectionOutcome[]; targets: string[] }> {
  function pathOf(action: Action): string | undefined {
    return action.action === 'update' ? stores.get(action.id)?.path : undefined;
  }
  const candidates = actions.flatMap((action) => pathOf(action) ?? []);
  const changed = new Set(await committer.changedPaths([...new Set(candidates)]));
  const kept: Action[] = [];
  const rejections: RejectionOutcome[] = [];
  for (const action of actions) {
    const file = pathOf(action);
    if (action.action !== 'update' || file === undefined || !changed.has(file)) {
      kept.push(action);
      continue;
    }
    rejections.push({
      action: 'update',
      source: group.source,
      group: group.id,
      items: action.items,
      reason: `${file} has uncommitted changes`,
    });
  }
  return { actions: kept, rejections, targets: candidates.filter((file) => !changed.has(file)) };
}

// endregion | Helpers
