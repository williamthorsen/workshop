import type { IssueSummary } from '@williamthorsen/toolbelt.atlassian/candidate';

import { readRepoFieldValue } from './readRepoFieldValue.ts';
import type { WorkItemLedger } from './work-item-ledger.ts';
import type { WorktreeIndex } from './worktree-repos.ts';

/** The sources from which a listing's repos are resolved, in the order in which they are consulted. */
export interface RepoSources {
  readonly ledger: WorkItemLedger;
  /** Builds the worktree index, called only when a work item has neither a ledger entry nor field repos. */
  readonly readWorktreeIndex: () => WorktreeIndex;
  readonly repoFieldId?: string | undefined;
}

/** The repos of each work item that has any, and those of the work items whose repos a fallback found. */
export interface ResolvedRepos {
  readonly found: ReadonlyMap<string, readonly string[]>;
  readonly reposByKey: ReadonlyMap<string, readonly string[]>;
}

/**
 * Resolves each work item's repos from the first source that yields any: the ledger, then the repo field, then the
 * worktrees whose branches encode its key.
 *
 * @internal
 */
export function resolveWorkItemRepos(
  summaries: ReadonlyArray<IssueSummary<string>>,
  sources: RepoSources,
): ResolvedRepos {
  const { ledger, readWorktreeIndex, repoFieldId } = sources;
  const found = new Map<string, readonly string[]>();
  const reposByKey = new Map<string, readonly string[]>();

  for (const { customFields, key } of summaries) {
    const recorded = ledger.get(key) ?? [];
    if (recorded.length > 0) {
      reposByKey.set(key, recorded);
      continue;
    }

    const fromField = repoFieldId === undefined ? [] : readRepoFieldValue(customFields[repoFieldId]);
    const repos = fromField.length > 0 ? fromField : (readWorktreeIndex().get(key) ?? []);
    if (repos.length === 0) continue;

    reposByKey.set(key, repos);
    found.set(key, repos);
  }

  return { found, reposByKey };
}
