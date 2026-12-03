import { spawnSync } from 'node:child_process';

import { omitRepositoryEnv } from './omitRepositoryEnv.ts';

const NOT_A_REPOSITORY = /not a git repository/i;
const NOT_A_REPOSITORY_STATUS = 128;

/** Whether a directory contains files in the git index, or why git could not tell. */
export type TrackedFilesResult = { readonly failure: string } | { readonly tracked: boolean };

/**
 * Reports whether the git index lists any file under a directory, which is untracked when the directory lies outside
 * every work tree. Any other git failure, including a git that cannot be spawned, is returned as a failure. Never
 * throws.
 *
 * @internal
 */
export function findTrackedFiles(dir: string): TrackedFilesResult {
  const { error, status, stderr, stdout } = spawnSync('git', ['-C', dir, 'ls-files', '-z', '--', '.'], {
    encoding: 'utf8',
    // Fix the locale so that the outside-a-work-tree message matches.
    env: { ...omitRepositoryEnv(process.env), LC_ALL: 'C' },
  });

  if (error !== undefined) return { failure: error.message };
  if (status === NOT_A_REPOSITORY_STATUS && NOT_A_REPOSITORY.test(stderr)) return { tracked: false };
  if (status !== 0) {
    const detail = stderr.trim().split('\n').at(-1);

    return { failure: detail === undefined || detail === '' ? `git exit ${status}` : `git exit ${status}: ${detail}` };
  }

  return { tracked: stdout !== '' };
}
