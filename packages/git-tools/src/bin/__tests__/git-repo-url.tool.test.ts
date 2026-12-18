import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

const ENTRY_POINT = path.join(import.meta.dirname, '../git-repo-url.ts');

describe('git-repo-url', () => {
  it('applies an insteadOf rewrite to the URL of origin', () => {
    using tree = createTempTree({ gitconfig: '', 'repo/': '' }, { prefix: 'git-repo-url-' });
    const env = buildGitEnv(tree);
    runGit(['init', '--quiet'], tree.resolve('repo'), env);
    runGit(['remote', 'add', 'origin', 'gh:owner/repo.git'], tree.resolve('repo'), env);
    runGit(['config', '--file', tree.resolve('gitconfig'), 'url.git@github.com:.insteadOf', 'gh:'], tree.dir, env);

    const { status, stderr, stdout } = spawnSync(process.execPath, [ENTRY_POINT], {
      cwd: tree.resolve('repo'),
      encoding: 'utf8',
      env,
    });

    expect(stderr).toBe('');
    expect(stdout).toBe('https://github.com/owner/repo\n');
    expect(status).toBe(0);
  });

  it('prints the URL of the commit that --commit names', () => {
    using tree = createTempTree({ gitconfig: '', 'repo/': '' }, { prefix: 'git-repo-url-' });
    const env = buildGitEnv(tree);
    const repo = tree.resolve('repo');
    runGit(['init', '--quiet'], repo, env);
    runGit(['remote', 'add', 'origin', 'git@github.com:owner/repo.git'], repo, env);
    runGit(
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.com',
        'commit',
        '--quiet',
        '--allow-empty',
        '--message=one',
      ],
      repo,
      env,
    );
    const sha = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8', env }).stdout.trim();

    const { status, stderr, stdout } = spawnSync(process.execPath, [ENTRY_POINT, '--commit', 'HEAD'], {
      cwd: repo,
      encoding: 'utf8',
      env,
    });

    expect(stderr).toBe('');
    expect(stdout).toBe(`https://github.com/owner/repo/commit/${sha}\n`);
    expect(status).toBe(0);
  });

  it('exits 1 outside a git work tree', () => {
    using tree = createTempTree({ gitconfig: '', 'plain/': '' }, { prefix: 'git-repo-url-' });

    const { status, stderr, stdout } = spawnSync(process.execPath, [ENTRY_POINT], {
      cwd: tree.resolve('plain'),
      encoding: 'utf8',
      env: { ...buildGitEnv(tree), GIT_CEILING_DIRECTORIES: tree.dir },
    });

    expect(stderr).toBe('git-repo-url: Not inside a git work tree.\n');
    expect(stdout).toBe('');
    expect(status).toBe(1);
  });

  it('runs as `git repo-url` when it is on PATH', () => {
    using tree = createTempTree({ gitconfig: '', 'repo/': '' }, { prefix: 'git-repo-url-' });
    const shimPath = tree.write(
      'bin/git-repo-url',
      `#!/usr/bin/env bash\nexec ${quoteForShell(process.execPath)} ${quoteForShell(ENTRY_POINT)} "$@"\n`,
    );
    fs.chmodSync(shimPath, 0o755);
    const env = { ...buildGitEnv(tree), PATH: `${tree.resolve('bin')}${path.delimiter}${process.env['PATH'] ?? ''}` };
    runGit(['init', '--quiet'], tree.resolve('repo'), env);
    runGit(['remote', 'add', 'origin', 'git@github.com:owner/repo.git'], tree.resolve('repo'), env);

    const { status, stderr, stdout } = spawnSync('git', ['repo-url'], {
      cwd: tree.resolve('repo'),
      encoding: 'utf8',
      env,
    });

    expect(stderr).toBe('');
    expect(stdout).toBe('https://github.com/owner/repo\n');
    expect(status).toBe(0);
  });
});

// region | Helpers

/** Builds an environment in which git reads only the tree's own global config, never the developer's. */
function buildGitEnv(tree: TempTree): NodeJS.ProcessEnv {
  return { ...process.env, GIT_CONFIG_GLOBAL: tree.resolve('gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
}

/** Wraps a value for bash, so that a path holding a space or a quote survives. */
function quoteForShell(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

/** Runs a git command that a test depends on, failing the test with git's message when it does not succeed. */
function runGit(args: string[], cwd: string, env: NodeJS.ProcessEnv): void {
  const { status, stderr } = spawnSync('git', args, { cwd, encoding: 'utf8', env });
  if (status !== 0) throw new Error(`git ${args.join(' ')} failed: ${stderr}`);
}

// endregion | Helpers
