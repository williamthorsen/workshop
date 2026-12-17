import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { listWorktreeBranches, readMainWorktreeRoot, readOriginUrl } from '../git-effects.ts';

describe(listWorktreeBranches, () => {
  it('lists the branch of the main worktree and of each linked one, skipping a detached worktree', () => {
    using tree = createTempTree({ 'repo/file.txt': 'x' }, { prefix: 'atlassian-tools-' });
    const repo = tree.resolve('repo');
    git(repo, 'init', '--quiet', '--initial-branch=main');
    git(repo, 'add', '.');
    git(repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--message=init');
    git(repo, 'worktree', 'add', '--quiet', '-b', 'PROJ-12_fix', tree.resolve('linked'));
    git(repo, 'worktree', 'add', '--quiet', '--detach', tree.resolve('detached'));

    expect(listWorktreeBranches(tree.resolve('linked'))).toStrictEqual(['main', 'PROJ-12_fix']);
  });

  it('returns none for a directory outside any repo', () => {
    using tree = createTempTree({ 'plain/.keep': '' }, { prefix: 'atlassian-tools-' });

    expect(listWorktreeBranches(tree.resolve('plain'))).toStrictEqual([]);
  });
});

describe(readMainWorktreeRoot, () => {
  it('returns the main clone from the clone, a subdirectory, and a linked worktree', () => {
    using tree = createTempTree({ 'repo/src/file.txt': 'x' }, { prefix: 'atlassian-tools-' });
    const repo = tree.resolve('repo');
    git(repo, 'init', '--quiet', '--initial-branch=main');
    git(repo, 'add', '.');
    git(repo, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '--quiet', '--message=init');
    git(repo, 'worktree', 'add', '--quiet', '-b', 'PROJ-12_fix', tree.resolve('linked'));
    const root = readMainWorktreeRoot(repo);

    // git reports the resolved path, which differs from the tmpdir's own when it sits behind a symlink.
    expect(root).toBe(fs.realpathSync(repo));
    expect(readMainWorktreeRoot(tree.resolve('repo/src'))).toBe(root);
    expect(readMainWorktreeRoot(tree.resolve('linked'))).toBe(root);
  });

  it('returns undefined for a directory outside any repo', () => {
    using tree = createTempTree({ 'plain/.keep': '' }, { prefix: 'atlassian-tools-' });

    expect(readMainWorktreeRoot(tree.resolve('plain'))).toBeUndefined();
  });
});

describe(readOriginUrl, () => {
  // Keep the developer's git config, such as a `url.<base>.insteadOf` rewrite, from changing the URL that git reports.
  beforeEach(() => {
    vi.stubEnv('GIT_CONFIG_GLOBAL', '/dev/null');
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1');
  });

  it("returns the origin's URL from a subdirectory of the repo", () => {
    using tree = createTempTree({ 'repo/src/.keep': '' }, { prefix: 'atlassian-tools-' });
    git(tree.resolve('repo'), 'init', '--quiet');
    git(tree.resolve('repo'), 'remote', 'add', 'origin', 'git@github.com:owner/name.git');

    expect(readOriginUrl(tree.resolve('repo/src'))).toBe('git@github.com:owner/name.git');
  });

  it('returns undefined for a repo without an origin', () => {
    using tree = createTempTree({ 'repo/.keep': '' }, { prefix: 'atlassian-tools-' });
    git(tree.resolve('repo'), 'init', '--quiet');

    expect(readOriginUrl(tree.resolve('repo'))).toBeUndefined();
  });

  it('returns undefined for a directory outside any repo', () => {
    using tree = createTempTree({ 'plain/.keep': '' }, { prefix: 'atlassian-tools-' });

    expect(readOriginUrl(tree.resolve('plain'))).toBeUndefined();
  });
});

// region | Helpers

/** Runs git in a directory, failing the test when git fails. */
function git(dir: string, ...args: string[]): void {
  const { status, stderr } = spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8' });
  if (status !== 0) throw new Error(`git ${args.join(' ')} failed: ${stderr}`);
}

// endregion | Helpers
