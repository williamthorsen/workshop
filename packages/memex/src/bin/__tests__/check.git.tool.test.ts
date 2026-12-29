import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const INVALID = renderRecord({ id: IDS.a, 'created-at': 'soon' });

const RECORD = `store/records/a--${IDS.a}.md`;

describe('memex store check over git', () => {
  it('checks the git index under --staged, for a store in a subdirectory of its repository', async () => {
    using tree = createRepository();
    fs.writeFileSync(tree.resolve(RECORD), INVALID);

    await expect(check(tree, ['--staged'])).resolves.toMatchObject({ exitCode: 0 });

    git(tree, 'add', '--all');

    const { exitCode, stdout } = await check(tree, ['--staged']);
    expect(exitCode).toBe(1);
    expect(stdout).toContain(`records/a--${IDS.a}.md: error schema: `);
  });

  it('checks the files of a commit under --tree', async () => {
    using tree = createRepository();
    fs.writeFileSync(tree.resolve(RECORD), INVALID);
    git(tree, 'commit', '--all', '--quiet', '--message', 'Break the record');

    await expect(check(tree, ['--tree', 'HEAD'])).resolves.toMatchObject({ exitCode: 1 });
    await expect(check(tree, ['--tree', 'HEAD~1'])).resolves.toMatchObject({ exitCode: 0 });
  });

  it('exits 1 with the reason when git cannot read the store', async () => {
    using tree = createRepository();

    const unknown = await check(tree, ['--tree', 'no-such-rev']);
    expect(unknown.exitCode).toBe(1);
    expect(unknown.stdout).toBe('');
    expect(unknown.stderr).toMatch(/^memex store check: git .+ failed/);

    fs.writeFileSync(tree.resolve('other/store.yaml'), renderManifest({ id: 'other' }));
    const unstaged = await check(tree, ['--staged'], 'other');
    expect(unstaged.exitCode).toBe(1);
    expect(unstaged.stderr).toMatch(/^memex store check: .+other is not a memex store: store\.yaml is missing/);
  });
});

// region | Helpers

/** Runs `memex store check` from a directory of the tree, by default the store's. */
function check(tree: TempTree, args: readonly string[], cwd = 'store'): Promise<BufferedRun> {
  const effects: RunEffects = {
    cwd: () => tree.resolve(cwd),
    now: () => new Date('2026-01-01T00:00:00Z'),
    readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
    resolveVersion: () => '0.0.0',
  };
  return runWithBuffers(['store', 'check', ...args], effects);
}

/** Creates a repository whose one commit holds a valid store under `store/`, and an empty `other/` directory. */
function createRepository(): TempTree {
  const tree = createTempTree({
    'store/store.yaml': renderManifest({ id: 'store' }),
    [RECORD]: renderRecord({ id: IDS.a }),
    'other/.keep': '',
  });
  git(tree, 'init', '--quiet');
  git(tree, 'add', '--all');
  git(tree, 'commit', '--quiet', '--message', 'Add the store');
  return tree;
}

/** Runs git in the tree with an identity of its own, so that the user's configuration does not affect the commit. */
function git(tree: TempTree, ...args: string[]): void {
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args],
    {
      cwd: tree.dir,
      stdio: 'ignore',
    },
  );
}

// endregion | Helpers
