import { spawnSync } from 'node:child_process';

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
