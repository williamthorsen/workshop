import { execFile } from 'node:child_process';

import type { Committer } from './Committer.ts';

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/**
 * Returns a `Committer` that runs git in the store's root. A commit names its paths with `--only`, so another staged
 * change stays staged and out of it, and the repository's hooks run as for any commit. A failed commit unstages its
 * paths.
 */
export function createGitCommitter(storeDir: string): Committer {
  return {
    async isWorkTree() {
      try {
        return (await runGit(storeDir, ['rev-parse', '--is-inside-work-tree'])).trim() === 'true';
      } catch {
        return false;
      }
    },

    async changedPaths(paths) {
      if (paths.length === 0) return [];
      // Porcelain output names paths relative to the repository's root, whatever the working directory.
      const prefix = (await runGit(storeDir, ['rev-parse', '--show-prefix'])).trim();
      const output = await runGit(storeDir, [
        'status',
        '--porcelain=v1',
        '-z',
        '--untracked-files=all',
        '--',
        ...paths,
      ]);
      const changed = new Set(readStatusPaths(output));
      return paths.filter((file) => changed.has(`${prefix}${file}`));
    },

    async commit(paths, message) {
      await runGit(storeDir, ['add', '--', ...paths]);
      try {
        await runGit(storeDir, ['commit', '--quiet', '--only', '--message', message, '--', ...paths]);
      } catch (error) {
        // Return the paths' index entries to HEAD, so that a failed commit leaves nothing of the run staged.
        try {
          await runGit(storeDir, ['reset', '--quiet', '--', ...paths]);
        } catch {
          // The commit's error is the one to report.
        }
        throw error;
      }
      return (await runGit(storeDir, ['rev-parse', 'HEAD'])).trim();
    },
  };
}

// region | Helpers

/** Returns the paths of a `git status --porcelain=v1 -z` listing, the source of a rename or a copy included. */
function readStatusPaths(output: string): string[] {
  const entries = output.split('\0').filter((entry) => entry !== '');
  const paths: string[] = [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index] ?? '';
    paths.push(entry.slice(3));
    // A rename or a copy is followed by an entry that holds its source path alone.
    if (!/^[RC]|^.[RC]/.test(entry)) continue;
    index++;
    const source = entries[index];
    if (source !== undefined) paths.push(source);
  }
  return paths;
}

/** Runs git in a directory and returns its standard output, or throws with the subcommand and git's reason. */
async function runGit(cwd: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    void execFile('git', args, { cwd, encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES }, (error, stdout, stderr) => {
      if (error === null) {
        resolve(stdout);
        return;
      }
      const reason = stderr.trim().split('\n', 1)[0] || error.message;
      reject(new Error(`git ${args[0] ?? ''} failed in ${cwd}: ${reason}`, { cause: error }));
    });
  });
}

// endregion | Helpers
