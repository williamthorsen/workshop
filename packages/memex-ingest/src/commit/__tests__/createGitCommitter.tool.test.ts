import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createGitCommitter } from '../createGitCommitter.ts';

describe(createGitCommitter, () => {
  it('reports a plain directory as outside a work tree', async () => {
    using tree = createTempTree({ 'store/store.yaml': '' });

    await expect(createGitCommitter(tree.resolve('store')).isWorkTree()).resolves.toBe(false);
  });

  it('reports a store in a subdirectory of a repository as inside a work tree', async () => {
    using tree = createRepository();

    await expect(createGitCommitter(tree.resolve('store')).isWorkTree()).resolves.toBe(true);
  });

  it('reports modified, staged, and untracked paths relative to the store, and omits clean and absent ones', async () => {
    using tree = createRepository();
    fs.writeFileSync(tree.resolve('store/records/modified.md'), 'changed\n');
    fs.writeFileSync(tree.resolve('store/records/staged.md'), 'changed\n');
    git(tree, 'add', 'store/records/staged.md');
    fs.writeFileSync(tree.resolve('store/records/untracked.md'), 'new\n');

    const changed = await createGitCommitter(tree.resolve('store')).changedPaths([
      'records/clean.md',
      'records/modified.md',
      'records/staged.md',
      'records/untracked.md',
      'records/absent.md',
    ]);

    expect(changed).toStrictEqual(['records/modified.md', 'records/staged.md', 'records/untracked.md']);
  });

  it('commits only the named paths, a new file included, and leaves another staged change staged', async () => {
    using tree = createRepository();
    fs.writeFileSync(tree.resolve('store/records/clean.md'), 'run edit\n');
    fs.writeFileSync(tree.resolve('store/records/new.md'), 'new\n');
    fs.writeFileSync(tree.resolve('store/records/staged.md'), 'someone else\n');
    git(tree, 'add', 'store/records/staged.md');

    const hash = await createGitCommitter(tree.resolve('store')).commit(
      ['records/clean.md', 'records/new.md'],
      'Ingest two records',
    );

    expect(hash).toBe(readGit(tree, 'rev-parse', 'HEAD'));
    expect(readGit(tree, 'show', '--name-only', '--format=%s', 'HEAD').split('\n')).toStrictEqual([
      'Ingest two records',
      '',
      'store/records/clean.md',
      'store/records/new.md',
    ]);
    expect(readGit(tree, 'diff', '--cached', '--name-only')).toBe('store/records/staged.md');
  });

  it('throws with the subcommand and git’s reason when a commit fails', async () => {
    using tree = createRepository();

    await expect(createGitCommitter(tree.resolve('store')).commit(['records/clean.md'], 'Nothing')).rejects.toThrow(
      /^git commit failed in /,
    );
  });

  it('unstages its paths when a hook refuses the commit, and leaves another staged change staged', async () => {
    using tree = createRepository();
    fs.writeFileSync(tree.resolve('.git/hooks/pre-commit'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    fs.writeFileSync(tree.resolve('store/records/clean.md'), 'run edit\n');
    fs.writeFileSync(tree.resolve('store/records/new.md'), 'new\n');
    fs.writeFileSync(tree.resolve('store/records/staged.md'), 'someone else\n');
    git(tree, 'add', 'store/records/staged.md');

    await expect(
      createGitCommitter(tree.resolve('store')).commit(['records/clean.md', 'records/new.md'], 'Refused'),
    ).rejects.toThrow(/^git commit failed in /);

    expect(readGit(tree, 'diff', '--cached', '--name-only')).toBe('store/records/staged.md');
  });
});

// region | Helpers

/** Creates a repository with an identity of its own and one commit that holds a store under `store/`. */
function createRepository(): TempTree {
  const tree = createTempTree({
    'store/store.yaml': '',
    'store/records/clean.md': 'clean\n',
    'store/records/modified.md': 'original\n',
    'store/records/staged.md': 'original\n',
  });
  git(tree, 'init', '--quiet');
  git(tree, 'config', 'user.name', 'Test');
  git(tree, 'config', 'user.email', 'test@example.com');
  git(tree, 'config', 'commit.gpgsign', 'false');
  git(tree, 'add', '--all');
  git(tree, 'commit', '--quiet', '--message', 'Add the store');
  return tree;
}

/** Runs git in the tree. */
function git(tree: TempTree, ...args: string[]): void {
  execFileSync('git', args, { cwd: tree.dir, stdio: 'ignore' });
}

/** Runs git in the tree and returns its trimmed output. */
function readGit(tree: TempTree, ...args: string[]): string {
  return execFileSync('git', args, { cwd: tree.dir, encoding: 'utf8' }).trim();
}

// endregion | Helpers
