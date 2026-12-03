import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { findTrackedFiles } from '../findTrackedFiles.ts';
import { commitTempRepo } from '../test-utils/commitTempRepo.ts';

describe(findTrackedFiles, () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('reports a directory that contains a committed file as tracked', () => {
    using tree = createTempTree({ 'repo/node_modules/fixture/index.js': '' });
    commitTempRepo(tree.resolve('repo'), ['node_modules/fixture/index.js']);

    expect(findTrackedFiles(tree.resolve('repo/node_modules'))).toStrictEqual({ tracked: true });
  });

  it('discovers the repository from the directory when the environment names a repository', () => {
    using tree = createTempTree({ 'repo/node_modules/fixture/index.js': '' });
    commitTempRepo(tree.resolve('repo'), ['node_modules/fixture/index.js']);
    vi.stubEnv('GIT_DIR', '.git');

    expect(findTrackedFiles(tree.resolve('repo/node_modules'))).toStrictEqual({ tracked: true });
  });

  it('reports a directory that contains only untracked files as untracked', () => {
    using tree = createTempTree({ 'repo/README.md': '', 'repo/node_modules/pkg/index.js': '' });
    commitTempRepo(tree.resolve('repo'), ['README.md']);

    expect(findTrackedFiles(tree.resolve('repo/node_modules'))).toStrictEqual({ tracked: false });
  });

  it('reports a directory outside every work tree as untracked', () => {
    using tree = createTempTree({ 'project/node_modules/pkg/index.js': '' });

    expect(findTrackedFiles(tree.resolve('project/node_modules'))).toStrictEqual({ tracked: false });
  });

  it('reports the spawn error when no git is on PATH', () => {
    using tree = createTempTree({ 'empty/.keep': '' });
    vi.stubEnv('PATH', tree.resolve('empty'));

    expect(findTrackedFiles(tree.dir)).toMatchObject({ failure: expect.stringContaining('ENOENT') });
  });
});
