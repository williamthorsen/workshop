import fs from 'node:fs';
import process from 'node:process';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createGhOwnerLister, createGhReader } from '../github-repo.ts';

describe(createGhReader, () => {
  it('reads the visibility and decodes the runner variable', () => {
    using bin = fakeGh({ repo: { stdout: 'private' }, variable: { stdout: '"imac2"' } });
    expect(createGhReader(bin.env)('owner/app')).toStrictEqual({
      runner: 'imac2',
      runnerProblem: undefined,
      visibility: 'private',
    });
  });

  it('reads an unset variable from a 404 as no runner', () => {
    using bin = fakeGh({
      repo: { stdout: 'public' },
      variable: { status: 1, stderr: 'gh: Not Found (HTTP 404)' },
    });
    expect(createGhReader(bin.env)('owner/app')).toStrictEqual({
      runner: undefined,
      runnerProblem: undefined,
      visibility: 'public',
    });
  });

  it('reports an unsupported variable value without failing the read', () => {
    using bin = fakeGh({ repo: { stdout: 'public' }, variable: { stdout: '["self-hosted"]' } });
    expect(createGhReader(bin.env)('owner/app')).toStrictEqual({
      runner: undefined,
      runnerProblem: 'selects more than one label: ["self-hosted"]',
      visibility: 'public',
    });
  });

  it('fails the read on any other variable error', () => {
    using bin = fakeGh({
      repo: { stdout: 'public' },
      variable: { status: 1, stderr: 'gh: Resource not accessible (HTTP 403)\nmore' },
    });
    expect(createGhReader(bin.env)('owner/app')).toBe('gh: Resource not accessible (HTTP 403)');
  });

  it('fails the read when the repo cannot be read, without reading the variable', () => {
    using bin = fakeGh({ repo: { status: 1, stderr: 'gh: Not Found (HTTP 404)' }, variable: { stdout: 'never' } });
    expect(createGhReader(bin.env)('owner/app')).toBe('gh: Not Found (HTTP 404)');
  });

  it('reports a gh that cannot be started', () => {
    expect(createGhReader({ PATH: '/nonexistent' })('owner/app')).toMatch(/^cannot run gh: /);
  });
});

describe(createGhOwnerLister, () => {
  it('lists every repo of the owner with its archived flag', () => {
    using bin = fakeGh({
      list: {
        stdout: '[{"isArchived":false,"nameWithOwner":"owner/app"},{"isArchived":true,"nameWithOwner":"owner/old"}]',
      },
    });
    expect(createGhOwnerLister(bin.env)('owner')).toStrictEqual([
      { isArchived: false, repo: 'owner/app' },
      { isArchived: true, repo: 'owner/old' },
    ]);
  });

  it('passes the owner, the limit, and the fields to gh repo list', () => {
    using bin = fakeGh({ list: { stdout: '[]' } });
    expect(createGhOwnerLister(bin.env, 50)('someone')).toStrictEqual([]);
    expect(bin.readListArgs()).toBe('repo list someone --limit 50 --json isArchived,nameWithOwner');
  });

  it('fails a listing as long as the limit, which gh may have cut short', () => {
    using bin = fakeGh({
      list: {
        stdout: '[{"isArchived":false,"nameWithOwner":"owner/a"},{"isArchived":false,"nameWithOwner":"owner/b"}]',
      },
    });
    expect(createGhOwnerLister(bin.env, 2)('owner')).toBe(
      'gh listed 2 repos, the most that it was asked for, so some may be missing',
    );
  });

  it.each([
    ['output that is not JSON', 'nope', 'gh printed a listing that is not JSON'],
    ['JSON that is not a list', '{}', 'gh printed a listing that is not a list'],
    [
      'an item without nameWithOwner',
      '[{"isArchived":false}]',
      'gh printed a listing whose items lack isArchived or nameWithOwner',
    ],
  ])('fails on %s', (_, stdout, message) => {
    using bin = fakeGh({ list: { stdout } });
    expect(createGhOwnerLister(bin.env)('owner')).toBe(message);
  });

  it("reports gh's failure", () => {
    using bin = fakeGh({ list: { status: 1, stderr: 'GraphQL: Could not resolve to a User (owner)' } });
    expect(createGhOwnerLister(bin.env)('owner')).toBe('GraphQL: Could not resolve to a User (owner)');
  });
});

// region | Helpers

/** The output of one fake `gh` call. */
interface FakeCall {
  status?: number;
  stderr?: string;
  stdout?: string;
}

/**
 * Writes a `gh` script that answers `repo list`, recording its arguments, `api repos/<repo>`, and
 * `api repos/<repo>/actions/variables/CI_RUNS_ON` with the given outputs, each absent call failing, and returns an
 * environment that puts it first on `PATH`.
 */
function fakeGh(calls: { list?: FakeCall; repo?: FakeCall; variable?: FakeCall }): Disposable & {
  env: Record<string, string | undefined>;
  readListArgs: () => string;
} {
  const script = `#!/bin/sh
case "$1 $2" in
  'repo list') printf '%s' "$*" > "$(dirname "$0")/list-args"; ${renderCall(calls.list)} ;;
  'api '*/actions/variables/CI_RUNS_ON) ${renderCall(calls.variable)} ;;
  *) ${renderCall(calls.repo)} ;;
esac
`;
  const tree = createTempTree({ 'bin/gh': script }, { prefix: 'repo-tools-gh-' });
  fs.chmodSync(tree.resolve('bin/gh'), 0o755);
  return {
    env: { PATH: `${tree.resolve('bin')}:${process.env['PATH'] ?? ''}` },
    readListArgs: () => tree.read('bin/list-args'),
    [Symbol.dispose]: () => tree[Symbol.dispose](),
  };
}

/** Renders the shell commands that print a call's output and exit with its status, or fail for an absent call. */
function renderCall(call: FakeCall = UNEXPECTED_CALL): string {
  return String.raw`printf '%s\n' '${call.stdout ?? ''}'; printf '%s\n' '${call.stderr ?? ''}' >&2; exit ${call.status ?? 0}`;
}

/** The output of a call that a test did not expect. */
const UNEXPECTED_CALL: FakeCall = { status: 1, stderr: 'unexpected gh call' };

// endregion | Helpers
