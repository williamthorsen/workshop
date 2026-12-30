import type { Committer } from '../Committer.ts';

/** A commit that a fake committer recorded. */
export interface FakeCommit {
  readonly paths: readonly string[];
  readonly message: string;
}

/** A `Committer` that records its commits, with the array that holds them. */
export interface FakeCommitter extends Committer {
  readonly commits: FakeCommit[];
}

/**
 * Creates a `Committer` that reports the `changed` paths as having uncommitted changes, reports a work tree unless
 * `workTree` is false, and records each commit after calling `onCommit`, or throws from `commit` when `failCommit` is
 * true.
 */
export function createFakeCommitter(
  options: {
    readonly changed?: readonly string[];
    readonly workTree?: boolean;
    readonly failCommit?: boolean;
    readonly onCommit?: (paths: readonly string[]) => void;
  } = {},
): FakeCommitter {
  const { changed = [], failCommit = false, onCommit, workTree = true } = options;
  const commits: FakeCommit[] = [];
  return {
    commits,
    isWorkTree: () => Promise.resolve(workTree),
    changedPaths: (paths) => Promise.resolve(paths.filter((file) => changed.includes(file))),
    commit(paths, message) {
      if (failCommit) return Promise.reject(new Error('git commit failed: a hook refused the commit'));
      onCommit?.(paths);
      commits.push({ paths: [...paths], message });
      return Promise.resolve(`${String(commits.length).padStart(7, '0')}${'0'.repeat(33)}`);
    },
  };
}
