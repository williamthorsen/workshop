import { spawnSync } from 'node:child_process';
import path from 'node:path';

/** The project name of a working directory at the filesystem root, whose basename is empty. */
const ROOT_PROJECT_NAME = 'root';

/**
 * Returns the name of the project that `cwd` belongs to: the name of its checkout's main worktree, so that every
 * worktree of a repository shares one name, or the checkout's own top-level name when its git directory is not a
 * `.git` beside a main worktree, as in a submodule. Outside a checkout, or when git fails, returns the basename of
 * `cwd`.
 */
export function readProjectName(cwd: string): string {
  const topLevel = runGit(cwd, ['rev-parse', '--show-toplevel']);
  if (topLevel === undefined) return nameDirectory(cwd);
  const commonDir = runGit(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const root = commonDir !== undefined && path.basename(commonDir) === '.git' ? path.dirname(commonDir) : topLevel;
  return nameDirectory(root);
}

// region | Helpers

/** Returns the basename of `directory`, or `root` for the filesystem root. */
function nameDirectory(directory: string): string {
  return path.basename(directory) || ROOT_PROJECT_NAME;
}

/** Runs git in `cwd` and returns its trimmed output, or `undefined` when git is absent, fails, or prints nothing. */
function runGit(cwd: string, args: readonly string[]): string | undefined {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  if (result.error !== undefined || result.status !== 0) return undefined;
  const output = result.stdout.trim();
  return output === '' ? undefined : output;
}

// endregion | Helpers
