import { spawnSync } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readDirectory } from '../readDirectory.ts';
import { readGitIndex } from '../readGitIndex.ts';
import { readGitTree } from '../readGitTree.ts';

const GIT_IDENTITY = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'];

describe('the git-backed file sources', () => {
  let tree: TempTree;
  let store: string;
  let firstCommit: string;

  beforeAll(() => {
    tree = createTempTree(
      {
        '.gitignore': 'ignored.md\n',
        'README.md': 'outside the store\n',
        'store/store.yaml': 'id: example\n',
        'store/records/a.md': 'first\n',
        'store/records/ignored.md': 'ignored\n',
        'store/records/.DS_Store': 'dot\n',
        'store/records/deleted.md': 'deleted\n',
      },
      { prefix: 'memex-git-' },
    );
    store = path.join(tree.dir, 'store');
    git(tree.dir, 'init', '--quiet', '--initial-branch=main');
    git(
      tree.dir,
      'add',
      '.gitignore',
      'README.md',
      'store/store.yaml',
      'store/records/a.md',
      'store/records/deleted.md',
    );
    git(tree.dir, 'add', '--force', 'store/records/ignored.md', 'store/records/.DS_Store');
    git(tree.dir, ...GIT_IDENTITY, 'commit', '--quiet', '--message=first');
    firstCommit = git(tree.dir, 'rev-parse', 'HEAD');
    writeFileSync(path.join(store, 'records/a.md'), 'second\n');
    writeFileSync(path.join(store, 'records/untracked.md'), 'untracked\n');
    writeFileSync(path.join(store, 'records/ignored-too.md'), 'x\n');
    writeFileSync(path.join(tree.dir, '.gitignore'), 'ignored.md\nignored-too.md\n');
    rmSync(path.join(store, 'records/deleted.md'));
  });

  afterAll(() => {
    tree[Symbol.dispose]();
  });

  it('lists the working tree without ignored files, dot files, or deleted files, and with untracked ones', async () => {
    await expect(readDirectory(store).listFiles()).resolves.toStrictEqual([
      'records/a.md',
      'records/ignored.md',
      'records/untracked.md',
      'store.yaml',
    ]);
  });

  it('lists every staged file under the store root, dot files and force-added ones included', async () => {
    await expect(readGitIndex(store).listFiles()).resolves.toStrictEqual([
      'records/.DS_Store',
      'records/a.md',
      'records/deleted.md',
      'records/ignored.md',
      'store.yaml',
    ]);
  });

  it('reads a file from the index rather than the working tree', async () => {
    await expect(readGitIndex(store).readFile('records/a.md')).resolves.toBe('first\n');
  });

  it('reads a committed revision after the working tree has changed', async () => {
    const source = readGitTree(store, firstCommit);

    await expect(source.listFiles()).resolves.toContain('records/deleted.md');
    await expect(source.readFile('records/a.md')).resolves.toBe('first\n');
    await expect(source.readBytes('records/deleted.md')).resolves.toStrictEqual(new TextEncoder().encode('deleted\n'));
  });

  it('reports the reason that git gave for a missing file', async () => {
    await expect(readGitTree(store, firstCommit).readFile('records/missing.md')).rejects.toThrow(/git show failed/);
  });
});

// region | Helpers

function git(cwd: string, ...args: string[]): string {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`git ${args.join(' ')} failed: ${result.stderr}`);
  return result.stdout.trim();
}

// endregion | Helpers
