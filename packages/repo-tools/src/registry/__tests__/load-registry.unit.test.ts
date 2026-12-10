import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { loadRegistry, loadRegistryContents } from '../load-registry.ts';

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

  it('reads no local tier under localFile: false', () => {
    using home = createTempTree(
      { '.config/repos.yaml': BASE, '.config/repos.local.yaml': LOCAL },
      { prefix: 'repo-tools-' },
    );
    const entries = loadRegistry({ home: home.dir, localFile: false });
    expect(entries.map(({ name, path }) => ({ name, path }))).toStrictEqual([{ name: 'alpha', path: '~/repos/alpha' }]);
  });
});

describe(loadRegistryContents, () => {
  it('returns the entries with the exemptions merged across tiers and sorted by repo', () => {
    using home = createTempTree(
      {
        '.config/repos.yaml': `exempt:\n  owner/old: Archived.\n  owner/keep: Kept.\n${BASE}`,
        '.config/repos.local.yaml': `exempt:\n  Owner/Old: Retired.\n  owner/extra: Local.\n${LOCAL}`,
      },
      { prefix: 'repo-tools-' },
    );
    const { entries, exempt } = loadRegistryContents({ home: home.dir });
    expect(entries.map(({ name }) => name)).toStrictEqual(['alpha', 'beta']);
    expect(exempt).toStrictEqual([
      { reason: 'Local.', repo: 'owner/extra' },
      { reason: 'Kept.', repo: 'owner/keep' },
      { reason: 'Retired.', repo: 'Owner/Old' },
    ]);
  });

  it('reads a named file and no local tier under localFile: false', () => {
    using home = createTempTree(
      { 'repos.yaml': `exempt:\n  owner/old: Archived.\n${BASE}`, '.config/repos.local.yaml': 'repos: {}\n' },
      { prefix: 'repo-tools-' },
    );
    const contents = loadRegistryContents({ file: home.resolve('repos.yaml'), home: home.dir, localFile: false });
    expect(contents.entries.map(({ name, path }) => ({ name, path }))).toStrictEqual([
      { name: 'alpha', path: '~/repos/alpha' },
    ]);
    expect(contents.exempt).toStrictEqual([{ reason: 'Archived.', repo: 'owner/old' }]);
  });
});
