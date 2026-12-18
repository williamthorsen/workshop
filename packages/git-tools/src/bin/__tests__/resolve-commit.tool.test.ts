import { spawnSync } from 'node:child_process';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { resolveCommit } from '../read-remote-url.ts';

const GIT_IDENTITY = ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false'];

describe(resolveCommit, () => {
  let tree: TempTree;
  let first: string;
  let second: string;

  beforeAll(() => {
    tree = createTempTree({}, { prefix: 'resolve-commit-' });
    git(tree, 'init', '--quiet', '--initial-branch=main');
    git(tree, ...GIT_IDENTITY, 'commit', '--quiet', '--allow-empty', '--message=first');
    git(tree, ...GIT_IDENTITY, '-c', 'tag.gpgsign=false', 'tag', '--annotate', '--message=release', 'v1.0.0');
    git(tree, ...GIT_IDENTITY, 'commit', '--quiet', '--allow-empty', '--message=second');
    git(tree, 'branch', 'feature', 'HEAD~1');
    first = git(tree, 'rev-parse', 'HEAD~1');
    second = git(tree, 'rev-parse', 'HEAD');
  });

  afterAll(() => {
    tree[Symbol.dispose]();
  });

  it('resolves a branch', () => {
    expect(resolveCommit('feature', tree.dir)).toStrictEqual({ ok: true, sha: first });
  });

  it('peels an annotated tag to its commit', () => {
    expect(resolveCommit('v1.0.0', tree.dir)).toStrictEqual({ ok: true, sha: first });
  });

  it('expands an abbreviated SHA', () => {
    expect(resolveCommit(second.slice(0, 7), tree.dir)).toStrictEqual({ ok: true, sha: second });
  });

  it('resolves a relative reference', () => {
    expect(resolveCommit('HEAD~1', tree.dir)).toStrictEqual({ ok: true, sha: first });
  });

  it.each(['absent', 'HEAD^{tree}', '--all'])('reports %s as unresolved', (ref) => {
    expect(resolveCommit(ref, tree.dir)).toStrictEqual({ ok: false, reason: 'unresolved' });
  });
});

// region | Helpers

/** Runs a git command in the tree, returning its trimmed output and failing the test when it does not succeed. */
function git(tree: TempTree, ...args: string[]): string {
  const { status, stderr, stdout } = spawnSync('git', args, { cwd: tree.dir, encoding: 'utf8' });
  if (status !== 0) throw new Error(`git ${args.join(' ')} failed: ${stderr}`);

  return stdout.trim();
}

// endregion | Helpers
