import fs from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { buildFakePortableSource, type FakeRepository } from '../../portable-index/test-utils/fake-portable-source.ts';
import { runCaptured } from '../test-utils/run-captured.ts';

const REGISTRY = `repos:
  - name: app
    path: ~/repos/app
    repo: owner/app
  - name: local
    path: ~/repos/local
`;

const APP: FakeRepository = {
  commit: 'a'.repeat(40),
  files: {
    'package.json': JSON.stringify({ name: 'app', devDependencies: { vitest: '5.0.0' } }),
    'src/portable/toError.ts': "import { vi } from 'vitest';\nexport const toError = () => vi;",
  },
};

describe('portable compile', () => {
  it('reports what would change and writes nothing without --write', async () => {
    using tree = createTempTree({ 'repos.yaml': REGISTRY }, { prefix: 'repo-tools-portable-' });

    const result = await compile(tree.dir, ['index.json']);

    expect(result.status).toBe(0);
    expect(result.stdout.split('\n')).toStrictEqual([
      'INFO   owner/app: none → aaaaaaa: +1 −0 ~0 entries',
      'INFO   index.json differs; run thor-repo portable compile index.json --write to write it',
    ]);
    expect(result.stderr.split('\n')).toStrictEqual([
      'WARN   no repo, so not read, for: local',
      'WARN   owner/app: src/portable/toError.ts imports vitest, which its package declares only as a development dependency',
    ]);
    expect(fs.existsSync(tree.resolve('index.json'))).toBe(false);
  });

  it('writes the index under --write, then reports it current without reading the repository again', async () => {
    using tree = createTempTree({ 'repos.yaml': REGISTRY }, { prefix: 'repo-tools-portable-' });

    const first = await compile(tree.dir, ['index.json', '--write']);
    const written = fs.readFileSync(tree.resolve('index.json'), 'utf8');
    const source = buildFakePortableSource({ 'owner/app': APP });
    const second = await compile(tree.dir, ['index.json', '--write'], source);

    expect(first.stdout).toContain('CHANGE wrote index.json');
    expect(JSON.parse(written)).toMatchObject({ compiledAt: '2026-12-07T00:00:00.000Z', schema: 1 });
    expect(written.endsWith('}\n')).toBe(true);
    expect(source.extracted).toStrictEqual([]);
    expect(second.stdout.split('\n')).toStrictEqual([
      'PASS   1 repository unchanged',
      'PASS   index.json is current; nothing to write',
    ]);
    expect(fs.readFileSync(tree.resolve('index.json'), 'utf8')).toBe(written);
  });

  it('prints the result as one JSON document under --json', async () => {
    using tree = createTempTree({ 'repos.yaml': REGISTRY }, { prefix: 'repo-tools-portable-' });

    const result = await compile(tree.dir, ['index.json', '--json']);

    expect(JSON.parse(result.stdout)).toMatchObject({
      index: 'index.json',
      isChanged: true,
      isWrite: false,
      isWritten: false,
      repositories: [{ added: ['toError'], repository: 'owner/app', status: 'added' }],
      unreadEntries: ['local'],
    });
  });

  it('exits 1 when a repository cannot be read', async () => {
    using tree = createTempTree({ 'repos.yaml': REGISTRY }, { prefix: 'repo-tools-portable-' });

    const result = await compile(tree.dir, ['index.json'], buildFakePortableSource({ 'owner/app': 'HTTP 502' }));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('FAIL   owner/app: cannot read: HTTP 502; its entries are kept');
  });

  it('prints the help of the group and of the command, each with an example', async () => {
    const group = await runCaptured(['portable', '--help']);
    const command = await runCaptured(['portable', 'compile', '--help']);

    expect(group.status).toBe(0);
    expect(group.stdout).toContain('thor-repo portable compile portable-index.json --write');
    expect(command.status).toBe(0);
    expect(command.stdout).toContain('thor-repo portable compile portable-index.json --write');
  });

  it('warns about an existing index that it cannot use, and compiles every repository', async () => {
    using tree = createTempTree(
      { 'index.json': '{"schema":0}', 'repos.yaml': REGISTRY },
      { prefix: 'repo-tools-portable-' },
    );

    const result = await compile(tree.dir, ['index.json', '--write']);

    expect(result.stderr).toContain('WARN   index.json has schema 0, not 1; compiling every repository');
    expect(JSON.parse(fs.readFileSync(tree.resolve('index.json'), 'utf8'))).toMatchObject({ schema: 1 });
  });
});

// region | Helpers

/** Runs `portable compile` in a directory that holds the registry, against a fake source that serves `owner/app`. */
async function compile(
  dir: string,
  args: string[],
  source = buildFakePortableSource({ 'owner/app': APP }),
): ReturnType<typeof runCaptured> {
  return runCaptured(['portable', 'compile', ...args, '--file', `${dir}/repos.yaml`], {
    cwd: dir,
    env: { HOME: '/home/test' },
    portableSource: source,
  });
}

// endregion | Helpers
