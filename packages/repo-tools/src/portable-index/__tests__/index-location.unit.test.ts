import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { resolveIndexSource, type SourceInput } from '../index-location.ts';

describe(resolveIndexSource, () => {
  it('prefers --index to the environment variable and the config file', () => {
    using tree = createTempTree({ '.config/thor-repo/config.yaml': 'portableIndex: ~/from-config.json\n' });

    const resolved = resolveIndexSource(
      buildInput(tree.dir, { env: { THOR_REPO_PORTABLE_INDEX: 'owner/ops:index:env.json' }, indexFlag: 'flag.json' }),
    );

    expect(resolved).toStrictEqual({ origin: '--index', source: { kind: 'local', path: '/work/flag.json' } });
  });

  it('prefers the environment variable to the config file', () => {
    using tree = createTempTree({ '.config/thor-repo/config.yaml': 'portableIndex: ~/from-config.json\n' });

    const resolved = resolveIndexSource(
      buildInput(tree.dir, { env: { THOR_REPO_PORTABLE_INDEX: 'owner/ops:feature/x:data/index.json' } }),
    );

    expect(resolved).toStrictEqual({
      origin: 'THOR_REPO_PORTABLE_INDEX',
      source: { file: { path: 'data/index.json', ref: 'feature/x', repo: 'owner/ops' }, kind: 'github' },
    });
  });

  it('reads a mapping from the default config file', () => {
    using tree = createTempTree({
      '.config/thor-repo/config.yaml': 'portableIndex:\n  repo: owner/ops\n  ref: index\n  path: portable-index.json\n',
    });

    expect(resolveIndexSource(buildInput(tree.dir))).toStrictEqual({
      origin: 'portableIndex in ~/.config/thor-repo/config.yaml',
      source: { file: { path: 'portable-index.json', ref: 'index', repo: 'owner/ops' }, kind: 'github' },
    });
  });

  it('resolves a relative local path in a config file against its directory', () => {
    using tree = createTempTree({ 'conf/thor.yaml': 'portableIndex: ./index.json\n' });

    const resolved = resolveIndexSource(buildInput(tree.dir, { configFlag: tree.resolve('conf/thor.yaml') }));

    expect(resolved).toStrictEqual({
      origin: 'portableIndex in ~/conf/thor.yaml',
      source: { kind: 'local', path: tree.resolve('conf/index.json') },
    });
  });

  it('takes a string that starts as a path does as a local path', () => {
    using tree = createTempTree({});

    expect(resolveIndexSource(buildInput(tree.dir, { indexFlag: './owner/ops:index:x.json' }))).toStrictEqual({
      origin: '--index',
      source: { kind: 'local', path: '/work/owner/ops:index:x.json' },
    });
  });

  it('reports that nothing names an index', () => {
    using tree = createTempTree({});

    expect(resolveIndexSource(buildInput(tree.dir))).toStrictEqual({
      message:
        'no index is configured: pass --index, set THOR_REPO_PORTABLE_INDEX, or set portableIndex in ~/.config/thor-repo/config.yaml',
      status: 1,
    });
  });

  it('reports a --config path that does not exist as a usage error', () => {
    using tree = createTempTree({});

    expect(resolveIndexSource(buildInput(tree.dir, { configFlag: 'missing.yaml' }))).toStrictEqual({
      message: '--config missing.yaml: file not found',
      status: 2,
    });
  });

  it('reports a portableIndex value of an unexpected shape', () => {
    using tree = createTempTree({ '.config/thor-repo/config.yaml': 'portableIndex:\n  repo: owner/ops\n' });

    expect(resolveIndexSource(buildInput(tree.dir))).toStrictEqual({
      message:
        'portableIndex in ~/.config/thor-repo/config.yaml is neither a source string nor a mapping of repo, ref, and path',
      status: 1,
    });
  });

  it('reports a config file that is not valid YAML', () => {
    using tree = createTempTree({ '.config/thor-repo/config.yaml': 'portableIndex: [\n' });

    const resolved = resolveIndexSource(buildInput(tree.dir));

    expect(resolved).toMatchObject({ status: 1 });
    expect('message' in resolved && resolved.message).toMatch(/^cannot parse ~\/\.config\/thor-repo\/config\.yaml: /);
  });

  it('reports that the default config file cannot be found without HOME', () => {
    expect(resolveIndexSource({ ...buildInput('/home'), home: '' })).toMatchObject({ status: 1 });
  });
});

// region | Helpers

/** Builds the input of a resolution in which `home` is the home directory and `/work` the working directory. */
function buildInput(home: string, overrides: Partial<SourceInput> = {}): SourceInput {
  return { configFlag: undefined, cwd: '/work', env: {}, home, indexFlag: undefined, ...overrides };
}

// endregion | Helpers
