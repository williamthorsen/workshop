import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import process from 'node:process';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createGhPortableSource } from '../github-source.ts';

describe(createGhPortableSource, () => {
  describe('readHeads', () => {
    it('maps found repositories to heads and missing ones to failures', () => {
      const body = {
        data: {
          r0: { visibility: 'PUBLIC', defaultBranchRef: { name: 'main', target: { oid: 'a'.repeat(40) } } },
          r1: null,
        },
        errors: [{ message: 'Could not resolve to a Repository' }],
      };
      using gh = fakeGh({ graphql: { status: 1, stdout: JSON.stringify(body) } });

      expect(createGhPortableSource(gh.env).readHeads(['owner/app', 'owner/gone'])).toStrictEqual({
        'owner/app': { commit: 'a'.repeat(40), defaultBranch: 'main', visibility: 'public' },
        'owner/gone': 'not found on GitHub',
      });
    });

    it('reports a repository without a default branch', () => {
      using gh = fakeGh({
        graphql: { stdout: JSON.stringify({ data: { r0: { visibility: 'PRIVATE', defaultBranchRef: null } } }) },
      });

      expect(createGhPortableSource(gh.env).readHeads(['owner/empty'])).toStrictEqual({
        'owner/empty': 'has no default branch',
      });
    });

    it('reports a failed request as a failure of every repository', () => {
      using gh = fakeGh({ graphql: { status: 1, stderr: 'HTTP 401: Bad credentials' } });

      expect(createGhPortableSource(gh.env).readHeads(['owner/a', 'owner/b'])).toStrictEqual({
        'owner/a': 'HTTP 401: Bad credentials',
        'owner/b': 'HTTP 401: Bad credentials',
      });
    });
  });

  describe('extractTree', () => {
    it("extracts the tarball without GitHub's top-level directory", () => {
      using archive = createTempTree(
        { 'owner-app-abc1234/src/portable/toError.ts': 'export {};\n', 'owner-app-abc1234/package.json': '{}\n' },
        { prefix: 'repo-tools-archive-' },
      );
      const tarball = archive.resolve('archive.tar.gz');
      spawnSync('tar', ['-czf', tarball, '-C', archive.dir, 'owner-app-abc1234']);
      using gh = fakeGh({ tarball });
      using target = createTempTree({}, { prefix: 'repo-tools-tree-' });

      const failure = createGhPortableSource(gh.env).extractTree('owner/app', 'abc1234', target.dir);

      expect(failure).toBeUndefined();
      expect(fs.readFileSync(target.resolve('src/portable/toError.ts'), 'utf8')).toBe('export {};\n');
    });

    it('reports a failed download', () => {
      using gh = fakeGh({});
      using target = createTempTree({}, { prefix: 'repo-tools-tree-' });

      expect(createGhPortableSource(gh.env).extractTree('owner/app', 'abc1234', target.dir)).toBe(
        'gh: Not Found (HTTP 404)',
      );
    });
  });
});

// region | Helpers

/** The canned response of a fake `gh api graphql` call. */
interface FakeGraphql {
  status?: number;
  stderr?: string;
  stdout?: string;
}

/**
 * Installs a fake `gh` that answers `api graphql` with a canned body and `api repos/.../tarball/...` with the bytes of
 * a prepared tarball, or a 404 when the setup does not name one.
 */
function fakeGh(setup: { graphql?: FakeGraphql; tarball?: string }): Disposable & {
  env: Record<string, string | undefined>;
} {
  const graphql = setup.graphql ?? {};
  const tree = createTempTree(
    { 'graphql.json': graphql.stdout ?? '', 'graphql.err': graphql.stderr ?? '' },
    { prefix: 'repo-tools-gh-' },
  );
  const tarballCall =
    setup.tarball === undefined ? `echo 'gh: Not Found (HTTP 404)' >&2; exit 1` : `cat '${setup.tarball}'`;
  const script = `#!/bin/sh
case "$2" in
  graphql) cat '${tree.resolve('graphql.json')}'; cat '${tree.resolve('graphql.err')}' >&2; exit ${graphql.status ?? 0} ;;
  */tarball/*) ${tarballCall} ;;
  *) exit 2 ;;
esac
`;
  fs.mkdirSync(tree.resolve('bin'));
  fs.writeFileSync(tree.resolve('bin/gh'), script, { mode: 0o755 });
  return {
    env: { PATH: `${tree.resolve('bin')}:${process.env['PATH'] ?? ''}` },
    [Symbol.dispose]: () => tree[Symbol.dispose](),
  };
}

// endregion | Helpers
