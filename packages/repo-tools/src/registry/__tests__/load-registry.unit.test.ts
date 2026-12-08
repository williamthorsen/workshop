import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { loadRegistry } from '../load-registry.ts';

const BASE = 'repos:\n  - name: alpha\n    path: ~/repos/alpha\n    repo: owner/alpha\n    tags: [live]\n';
const LOCAL = 'repos:\n  - name: alpha\n    path: /mnt/alpha\n  - name: beta\n    path: ~/repos/beta\n';

describe(loadRegistry, () => {
  it('returns the local tier merged over the base from the defaults under home', () => {
    using home = createTempTree(
      { '.config/repos.yaml': BASE, '.config/repos.local.yaml': LOCAL },
      { prefix: 'repo-tools-' },
    );
    expect(loadRegistry({ home: home.dir })).toStrictEqual([
      {
        formerPaths: [],
        name: 'alpha',
        path: '/mnt/alpha',
        prefix: undefined,
        repo: 'owner/alpha',
        runner: undefined,
        stack: [],
        tags: ['live'],
        visibility: undefined,
      },
      {
        formerPaths: [],
        name: 'beta',
        path: '~/repos/beta',
        prefix: undefined,
        repo: undefined,
        runner: undefined,
        stack: [],
        tags: [],
        visibility: undefined,
      },
    ]);
  });

  it('reads missing default files as empty tiers', () => {
    using home = createTempTree({}, { prefix: 'repo-tools-' });
    expect(loadRegistry({ home: home.dir })).toStrictEqual([]);
  });

  it('reads named files in place of the defaults', () => {
    using tree = createTempTree({ 'base.yaml': BASE, 'local.yaml': LOCAL }, { prefix: 'repo-tools-' });
    const entries = loadRegistry({ file: tree.resolve('base.yaml'), home: '', localFile: tree.resolve('local.yaml') });
    expect(entries.map(({ name, path }) => ({ name, path }))).toStrictEqual([
      { name: 'alpha', path: '/mnt/alpha' },
      { name: 'beta', path: '~/repos/beta' },
    ]);
  });

  it('throws for a named file that does not exist', () => {
    using tree = createTempTree({ 'base.yaml': BASE }, { prefix: 'repo-tools-' });
    const localFile = tree.resolve('missing.yaml');
    expect(() => loadRegistry({ file: tree.resolve('base.yaml'), localFile })).toThrow(
      `registry not found: ${localFile}`,
    );
  });

  it('throws for a malformed tier, naming its file', () => {
    using home = createTempTree({ '.config/repos.local.yaml': 'repos: {}\n' }, { prefix: 'repo-tools-' });
    expect(() => loadRegistry({ home: home.dir })).toThrow(
      `cannot read the registry ${home.dir}/.config/repos.local.yaml: 'repos' is not a list`,
    );
  });

  it('throws without a home directory or a named base', () => {
    expect(() => loadRegistry({ home: '' })).toThrow('HOME is unset or empty');
  });
});
