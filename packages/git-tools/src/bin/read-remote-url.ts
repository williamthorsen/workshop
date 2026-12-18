import { spawnSync } from 'node:child_process';

const PEEL_TO_COMMIT = '^{commit}';

/**
 * Reports whether `cwd`, defaulting to the current directory, is inside a git work tree. A bare repository and a
 * directory outside any repository both report `outside`.
 */
export function checkWorkTree(cwd?: string): WorkTreeState {
  const { error, status, stdout } = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], { cwd, encoding: 'utf8' });

  if (isMissingCommand(error)) return 'git-missing';
  if (error !== undefined || status !== 0) return 'outside';

  return stdout.trim() === 'true' ? 'inside' : 'outside';
}

/**
 * Reads the URL of a remote through `git remote get-url`, which applies `insteadOf` rewrites, reporting git's own
 * message when git rejects the remote.
 */
export function readRemoteUrl(remote: string, cwd?: string): RemoteUrlResult {
  const { error, status, stderr, stdout } = spawnSync('git', ['remote', 'get-url', '--', remote], {
    cwd,
    encoding: 'utf8',
  });

  if (isMissingCommand(error)) return { ok: false, reason: 'git-missing', message: error.message };
  if (error !== undefined) return { ok: false, reason: 'failed', message: error.message };
  if (status !== 0) return { ok: false, reason: 'failed', message: stderr.trim() };

  return { ok: true, url: stdout.trim() };
}

/**
 * Resolves a reference, such as a branch, a tag, an abbreviated SHA, or `HEAD~2`, to the full SHA of the commit that
 * it names. Peels an annotated tag to its commit, and reports a reference that names a tree, a blob, or nothing as
 * `unresolved`.
 */
export function resolveCommit(ref: string, cwd?: string): CommitResult {
  const { error, status, stdout } = spawnSync(
    'git',
    ['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}${PEEL_TO_COMMIT}`],
    { cwd, encoding: 'utf8' },
  );

  if (isMissingCommand(error)) return { ok: false, reason: 'git-missing', message: error.message };
  if (error !== undefined || status !== 0) return { ok: false, reason: 'unresolved' };

  return { ok: true, sha: stdout.trim() };
}

/** The outcome of resolving a reference to a commit. */
export type CommitResult =
  | { readonly ok: true; readonly sha: string }
  | { readonly ok: false; readonly reason: 'unresolved' }
  | { readonly ok: false; readonly reason: 'git-missing'; readonly message: string };

/** The outcome of reading a remote's URL. */
export type RemoteUrlResult =
  | { readonly ok: true; readonly url: string }
  | { readonly ok: false; readonly reason: 'failed' | 'git-missing'; readonly message: string };

/** Where the working directory stands relative to a git work tree. */
export type WorkTreeState = 'git-missing' | 'inside' | 'outside';

// region | Helpers

/** Reports whether a spawn error means that the command is not on `PATH`. */
function isMissingCommand(error: Error | undefined): error is NodeJS.ErrnoException {
  return error !== undefined && 'code' in error && error.code === 'ENOENT';
}

// endregion | Helpers
