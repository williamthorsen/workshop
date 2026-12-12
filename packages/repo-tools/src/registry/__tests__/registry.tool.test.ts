import fs from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { readCurrentBranch } from '../../git/git-clone.ts';
import { git } from '../../test-utils/git-fixture.ts';
import { assertWritable } from '../write-registry.ts';

const FIXTURE = 'repos:\n  - name: alpha\n    path: ~/repos/alpha\n';

describe(assertWritable, () => {
  it('allows a file outside any git checkout', () => {
    using tree = createTempTree({}, { prefix: 'repo-tools-' });
    expect(assertWritable(tree.write('repos.yaml', FIXTURE), readCurrentBranch)).toBeUndefined();
  });

  it('allows a file in a checkout on another branch', () => {
    using tree = createTempTree({}, { prefix: 'repo-tools-' });
    const { dir } = tree;
    git(dir, 'init', '--quiet', '--initial-branch', 'main');
    expect(assertWritable(tree.write('repos.yaml', FIXTURE), readCurrentBranch)).toBeUndefined();
  });

  it('refuses a file reached through a link into a checkout on the live branch, naming --file', () => {
    using tree = createTempTree({}, { prefix: 'repo-tools-' });
    const { dir } = tree;
    const target = tree.write('live/repos.yaml', FIXTURE);
    git(`${dir}/live`, 'init', '--quiet', '--initial-branch', 'live');
    const link = `${dir}/repos.yaml`;
    fs.symlinkSync(target, link);
    const message = assertWritable(link, readCurrentBranch);
    expect(message).toContain(`resolves to ${target}`);
    expect(message).toContain('--file <branch worktree copy>');
  });
});
