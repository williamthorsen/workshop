import { spawnSync } from 'node:child_process';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { readOriginUrl } from '../git-effects.ts';

describe(readOriginUrl, () => {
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
