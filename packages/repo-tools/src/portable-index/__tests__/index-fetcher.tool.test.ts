import fs from 'node:fs';
import process from 'node:process';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createGhIndexFetcher, parseIncludedResponse } from '../index-fetcher.ts';

const FILE = { path: 'data/portable index.json', ref: 'feature/x', repo: 'owner/ops' };

describe(createGhIndexFetcher, () => {
  it('returns the body and the ETag of a 200 response, and encodes the ref and the path', () => {
    using gh = fakeGh({
      status: 0,
      stdout: 'HTTP/2.0 200 OK\r\nEtag: "v1"\r\nContent-Type: text/plain\r\n\r\n{"schema":1}\n',
    });

    expect(createGhIndexFetcher(gh.env)(FILE, undefined)).toStrictEqual({
      body: '{"schema":1}\n',
      etag: '"v1"',
      status: 'modified',
    });
    expect(gh.readArgs()).toStrictEqual([
      'api',
      '--include',
      '-H',
      'Accept: application/vnd.github.raw',
      'repos/owner/ops/contents/data/portable%20index.json?ref=feature%2Fx',
    ]);
  });

  it('sends the ETag and reports a 304 response, on which gh exits 1, as unmodified', () => {
    using gh = fakeGh({ status: 1, stderr: 'gh: HTTP 304', stdout: 'HTTP/2.0 304 Not Modified\r\nEtag: "v1"\r\n\r\n' });

    expect(createGhIndexFetcher(gh.env)(FILE, '"v1"')).toStrictEqual({ status: 'unmodified' });
    expect(gh.readArgs()).toContain('If-None-Match: "v1"');
  });

  it("reports another response by gh's first stderr line", () => {
    using gh = fakeGh({ status: 1, stderr: 'gh: Not Found (HTTP 404)\n', stdout: 'HTTP/2.0 404 Not Found\r\n\r\n{}' });

    expect(createGhIndexFetcher(gh.env)(FILE, undefined)).toBe('gh: Not Found (HTTP 404)');
  });
});

describe(parseIncludedResponse, () => {
  it('returns undefined for output without a status line', () => {
    expect(parseIncludedResponse('not http')).toBeUndefined();
  });
});

// region | Helpers

/** Installs a fake `gh` that records its arguments, one per line, and answers with a canned response. */
function fakeGh(response: { status: number; stderr?: string; stdout: string }): Disposable & {
  env: Record<string, string | undefined>;
  readArgs: () => string[];
} {
  const tree = createTempTree(
    { 'stdout.txt': response.stdout, 'stderr.txt': response.stderr ?? '' },
    { prefix: 'repo-tools-gh-' },
  );
  const script = String.raw`#!/bin/sh
for arg in "$@"; do printf '%s\n' "$arg"; done > '${tree.resolve('args.txt')}'
cat '${tree.resolve('stdout.txt')}'
cat '${tree.resolve('stderr.txt')}' >&2
exit ${response.status}
`;
  fs.mkdirSync(tree.resolve('bin'));
  fs.writeFileSync(tree.resolve('bin/gh'), script, { mode: 0o755 });
  return {
    env: { PATH: `${tree.resolve('bin')}:${process.env['PATH'] ?? ''}` },
    readArgs: () => fs.readFileSync(tree.resolve('args.txt'), 'utf8').trimEnd().split('\n'),
    [Symbol.dispose]: () => tree[Symbol.dispose](),
  };
}

// endregion | Helpers
