import path from 'node:path';

import { findBranchTicketRef } from '@williamthorsen/toolbelt.git/candidate';

import type { RunEffects } from './RunEffects.ts';

/** The effects through which the registry and its repos' worktrees are read. */
export type WorktreeEffects = Pick<RunEffects, 'homeDir' | 'listRegisteredRepos' | 'listWorktreeBranches'>;

/** Maps each work item key to the registered repos with a worktree on a branch that encodes it. */
export type WorktreeIndex = ReadonlyMap<string, readonly string[]>;

/**
 * Indexes the worktrees of the registered repos by the key of the project's work item that each one's branch
 * encodes, recording each repo under its registry name. A bare-numeric ref and another project's key do not
 * match. Returns the reason when the registry cannot be listed.
 *
 * @internal
 */
export function buildWorktreeIndex(
  effects: WorktreeEffects,
  projectKey: string,
): { readonly index: WorktreeIndex } | { readonly failure: string } {
  const listing = effects.listRegisteredRepos();
  if ('failure' in listing) return listing;

  const index = new Map<string, string[]>();
  if (!isBranchKey(projectKey)) return { index };

  const ownKey = projectKey.toUpperCase();
  for (const repo of listing.repos) {
    const dir = expandHome(repo.path, effects.homeDir());
    for (const branch of effects.listWorktreeBranches(dir)) {
      const ref = findBranchTicketRef(branch, { key: projectKey });
      if (ref?.key !== ownKey) continue;

      const key = `${ref.key}-${ref.number}`;
      const repos = index.get(key) ?? [];
      if (!repos.includes(repo.name)) repos.push(repo.name);
      index.set(key, repos);
    }
  }

  return { index };
}

/**
 * Resolves a path written with a leading `~` against the home directory.
 *
 * @internal
 */
export function expandHome(filePath: string, homeDir: string): string {
  if (filePath === '~') return homeDir;

  return filePath.startsWith('~/') ? path.join(homeDir, filePath.slice(2)) : filePath;
}

// region | Helpers

/** Reports whether a project key has the form that a branch can encode, which `findBranchTicketRef` requires. */
function isBranchKey(projectKey: string): boolean {
  try {
    findBranchTicketRef('', { key: projectKey });

    return true;
  } catch (error) {
    if (error instanceof RangeError) return false;
    throw error;
  }
}

// endregion | Helpers
