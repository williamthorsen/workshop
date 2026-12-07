import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { derivePackages, listWorkspaceDirectories } from '../packages.ts';
import { buildFactsReader } from '../source-tree.ts';

const HEAD = { commit: 'c'.repeat(40), repository: 'owner/tools', visibility: 'public' };

describe(derivePackages, () => {
  it('derives a record for each publishable workspace package, following re-exports to their sources', () => {
    const records = derive({
      'package.json': JSON.stringify({ name: 'tools-root', private: true }),
      'pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n  - '!packages/ignored'\n",
      'packages/objects/package.json': JSON.stringify({
        name: '@owner/objects',
        version: '5.0.0',
        description: 'Utilities for objects',
        exports: {
          '.': { types: './dist/esm/index.d.ts', default: './dist/esm/index.js' },
          './package.json': './package.json',
        },
        dependencies: { '@owner/errors': '1.0.0' },
      }),
      'packages/objects/src/index.ts':
        "export * from './isRecord.ts';\nexport { pick as select, type Picked } from './pick.ts';",
      'packages/objects/src/isRecord.ts':
        '/** Narrows a value to a plain object. */\nexport function isRecord(value: unknown): value is object { return true; }',
      'packages/objects/src/pick.ts':
        '/** Picks keys. */\nexport const pick = () => ({});\nexport type Picked = object;',
      'packages/unversioned/package.json': JSON.stringify({ name: '@owner/unversioned', main: './index.js' }),
      'packages/secret/package.json': JSON.stringify({
        name: '@owner/secret',
        version: '1.0.0',
        private: true,
        main: './index.js',
      }),
      'packages/ignored/package.json': JSON.stringify({ name: '@owner/ignored', version: '1.0.0', main: './index.js' }),
    });

    expect(records).toStrictEqual([
      {
        bin: [],
        dependencies: ['@owner/errors'],
        description: 'Utilities for objects',
        exports: [
          {
            description: 'Narrows a value to a plain object.',
            kind: 'function',
            name: 'isRecord',
            signature: 'isRecord(value: unknown): value is object',
          },
          { description: 'Picks keys.', kind: 'function', name: 'select', signature: 'pick()' },
          { kind: 'type', name: 'Picked' },
        ],
        kind: 'package',
        name: '@owner/objects',
        peerDependencies: [],
        runtime: 'universal',
        source: { ...HEAD, path: 'packages/objects' },
        version: '5.0.0',
      },
    ]);
  });

  it('records a CLI package with its bin names and empty exports', () => {
    const records = derive({
      'package.json': JSON.stringify({ name: '@owner/cli', version: '1.0.0', bin: { 'thor-cli': 'bin/cli.js' } }),
      'src/bin/cli.ts': "import process from 'node:process';\nprocess.exit(0);",
    });

    expect(records).toMatchObject([
      { bin: ['thor-cli'], exports: [], name: '@owner/cli', runtime: 'node', source: { path: '.' } },
    ]);
  });

  it('applies each runtime rule', () => {
    const records = derive({
      'package.json': JSON.stringify({ name: 'root', private: true, workspaces: ['packages/*'] }),
      'packages/native/package.json': manifest('native', { peerDependencies: { 'react-native': '1', react: '19' } }),
      'packages/ui/package.json': manifest('ui', { dependencies: { react: '19' } }),
      'packages/fs/package.json': manifest('fs', {}),
      'packages/fs/src/index.ts': "export { readFile } from 'node:fs';",
      'packages/fs/src/__tests__/index.unit.test.ts': '',
      'packages/pure/package.json': manifest('pure', {}),
      'packages/pure/src/index.ts': 'export const pure = 1;',
      'packages/pure/src/__tests__/pure.unit.test.ts': "import fs from 'node:fs';",
    });

    expect(Object.fromEntries(records.map((record) => [record.name, record.runtime]))).toStrictEqual({
      fs: 'node',
      native: 'react-native',
      pure: 'universal',
      ui: 'react',
    });
  });

  it('keeps a package whose entry points do not map to a source file, with empty exports', () => {
    const records = derive({
      'package.json': JSON.stringify({ name: 'built', version: '1.0.0', main: './out/main.js' }),
      'lib/main.ts': 'export const main = 1;',
    });

    expect(records).toMatchObject([{ exports: [], name: 'built' }]);
  });
});

describe(listWorkspaceDirectories, () => {
  it('lists the root alone for a repository without workspaces', () => {
    using tree = createTempTree({ 'package.json': '{}' }, { prefix: 'repo-tools-packages-' });

    expect(listWorkspaceDirectories(tree.dir)).toStrictEqual([tree.dir]);
  });
});

// region | Helpers

/** Derives the package records of a fixture tree. */
function derive(files: Record<string, string>): ReturnType<typeof derivePackages> {
  using tree = createTempTree(files, { prefix: 'repo-tools-packages-' });
  return derivePackages(buildFactsReader(ts), tree.dir, HEAD);
}

/** Builds a publishable manifest with a `src/index.ts` entry point and the given fields. */
function manifest(name: string, fields: Record<string, unknown>): string {
  return JSON.stringify({ name, version: '1.0.0', exports: './src/index.ts', ...fields });
}

// endregion | Helpers
