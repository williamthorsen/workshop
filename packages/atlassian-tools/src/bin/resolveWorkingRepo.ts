import path from 'node:path';

import { isRepoName } from './assertRepoName.ts';
import { deriveRepoName } from './deriveRepoName.ts';
import type { RunEffects } from './RunEffects.ts';
import { expandHome } from './worktree-repos.ts';

/** The effects through which the working directory's repo is resolved. */
export type WorkingRepoEffects = Pick<
  RunEffects,
  'cwd' | 'homeDir' | 'listRegisteredRepos' | 'readMainWorktreeRoot' | 'readOriginUrl'
>;

/** The working directory's repo name and the facts that its resolution read on the way. */
export interface WorkingRepoResolution {
  readonly repo: { readonly name: string; readonly source: 'origin' | 'registry' } | undefined;
  /** The working directory's `origin` URL, whichever source named the repo. */
  readonly originUrl: string | undefined;
  /** Why the registry could not be listed, when it could not. */
  readonly registryFailure: string | undefined;
}

/**
 * Resolves the working directory's repo name: the name of the registry entry whose path is the main worktree of
 * the working directory's repo, else the last path segment of its `origin` URL. The registry is read only inside a
 * repo.
 *
 * @internal
 */
export function resolveWorkingRepo(effects: WorkingRepoEffects): WorkingRepoResolution {
  const cwd = effects.cwd();
  const originUrl = effects.readOriginUrl(cwd);
  const root = effects.readMainWorktreeRoot(cwd);

  let registryFailure: string | undefined;
  if (root !== undefined) {
    const listing = effects.listRegisteredRepos();
    if ('failure' in listing) {
      registryFailure = listing.failure;
    } else {
      const entry = listing.repos.find(
        ({ name, path: repoPath }) => isRepoName(name) && isSamePath(expandHome(repoPath, effects.homeDir()), root),
      );
      if (entry !== undefined) return { originUrl, registryFailure, repo: { name: entry.name, source: 'registry' } };
    }
  }

  const originName = originUrl === undefined ? undefined : deriveRepoName(originUrl);

  return {
    originUrl,
    registryFailure,
    repo: originName === undefined ? undefined : { name: originName, source: 'origin' },
  };
}

// region | Helpers

/** Reports whether two absolute paths name the same location, ignoring a trailing slash and `.` segments. */
function isSamePath(a: string, b: string): boolean {
  return path.resolve(a) === path.resolve(b);
}

// endregion | Helpers
