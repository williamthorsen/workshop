import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { commitTempRepo } from '../test-utils/commitTempRepo.ts';

const ENTRY_POINT = path.join(import.meta.dirname, '../thor-node.ts');

describe('thor-node rm-modules', () => {
  it('deletes an untracked node_modules and keeps one that contains a committed file', () => {
    using tree = createTempTree({
      'repo/fixture/node_modules/dep/index.js': '',
      'repo/node_modules/pkg/index.js': '',
    });
    commitTempRepo(tree.resolve('repo'), ['fixture/node_modules/dep/index.js']);

    const { status, stdout } = spawnSync(process.execPath, [ENTRY_POINT, 'rm-modules'], {
      cwd: tree.resolve('repo'),
      encoding: 'utf8',
    });

    expect(status).toBe(0);
    expect(stdout).toContain(`${tree.resolve('repo/fixture/node_modules')} (contains files tracked by git)`);
    expect(tree.exists('repo/node_modules')).toBe(false);
    expect(tree.exists('repo/fixture/node_modules/dep/index.js')).toBe(true);
  });
});
