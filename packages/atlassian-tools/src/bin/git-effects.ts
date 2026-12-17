import { spawnSync } from 'node:child_process';

/**
 * Returns the root of the main worktree of the repo containing a directory, the same from the main clone, a linked
 * worktree, or a subdirectory of either; a bare repo returns its own directory. Returns `undefined` outside any repo.
 *
 * @internal
 */
export function readMainWorktreeRoot(dir: string): string | undefined {
  const result = spawnSync('git', ['-C', dir, 'worktree', 'list', '--porcelain'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (result.status !== 0) return undefined;

  return /^worktree (.+)$/m.exec(result.stdout)?.[1];
}

/**
 * Returns the URL of the `origin` remote of the repo containing a directory, or `undefined` when the directory is
 * outside any repo or the repo has no `origin`.
 *
 * @internal
 */
export function readOriginUrl(dir: string): string | undefined {
  const result = spawnSync('git', ['-C', dir, 'remote', 'get-url', 'origin'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (result.status !== 0) return undefined;

  return result.stdout.trim() || undefined;
}

/**
 * Lists the branch checked out in each worktree of the repo containing a directory, the main worktree included,
 * without `refs/heads/`. A bare or detached worktree has no branch and is skipped, and a directory that git cannot
 * read yields none.
 *
 * @internal
 */
export function listWorktreeBranches(dir: string): string[] {
  const result = spawnSync('git', ['-C', dir, 'worktree', 'list', '--porcelain'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  if (result.status !== 0) return [];

  return result.stdout.split('\n').flatMap((line) => /^branch refs\/heads\/(.+)$/.exec(line)?.[1] ?? []);
}
