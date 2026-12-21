import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { readProjectName } from '../read-project-name.ts';

describe(readProjectName, () => {
  it('names the repository from its main checkout and from a linked worktree', () => {
    using tree = createTempTree({ 'site/README.md': 'site' });
    const repoDir = tree.resolve('site');
    git(repoDir, 'init', '--quiet');
    git(repoDir, 'add', '.');
    git(repoDir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '--quiet', '-m', 'init');
    git(repoDir, 'worktree', 'add', '--quiet', tree.resolve('site.worktrees/42'));
    mkdirSync(tree.resolve('site/nested'));

    expect(readProjectName(repoDir)).toBe('site');
    expect(readProjectName(tree.resolve('site/nested'))).toBe('site');
    expect(readProjectName(tree.resolve('site.worktrees/42'))).toBe('site');
  });

  it('names the working directory outside a repository', () => {
    using tree = createTempTree({ 'loose/a.txt': 'a' });

    expect(readProjectName(tree.resolve('loose'))).toBe('loose');
  });
});

// region | Helpers

/** Runs git in `cwd`, isolated from the machine's global and system config. */
function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, {
    cwd,
    env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
    stdio: 'ignore',
  });
}

// endregion | Helpers
