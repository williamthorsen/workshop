import { execFileSync } from 'node:child_process';

const GIT_IDENTITY = ['-c', 'user.name=test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false'];

/**
 * Makes a directory a git repository and commits the given paths, relative to it, isolated from the machine's git
 * configuration so that hooks, signing, and identity there cannot change or break the commit.
 */
export function commitTempRepo(dir: string, paths: readonly string[]): void {
  runGit(dir, ['init', '--quiet']);
  runGit(dir, ['add', '--force', '--', ...paths]);
  runGit(dir, [...GIT_IDENTITY, 'commit', '--quiet', '--no-verify', '--message', 'fixture']);
}

// region | Helpers

/** Runs git in a directory with the global and system configuration ignored. */
function runGit(dir: string, args: readonly string[]): void {
  execFileSync('git', ['-C', dir, ...args], {
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    stdio: 'ignore',
  });
}

// endregion | Helpers
