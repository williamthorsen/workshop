import { describe, expect, it } from 'vitest';

import { buildCommitUrlBase } from '../build-commit-url-base.ts';

describe(buildCommitUrlBase, () => {
  it.each([
    ['https://github.com/owner/repo', 'https://github.com/owner/repo/commit/'],
    ['https://GitHub.com/owner/repo', 'https://GitHub.com/owner/repo/commit/'],
    ['https://github.com:443/owner/repo', 'https://github.com:443/owner/repo/commit/'],
    ['https://bitbucket.org/workspace/repo', 'https://bitbucket.org/workspace/repo/commits/'],
    ['https://BITBUCKET.ORG/workspace/repo', 'https://BITBUCKET.ORG/workspace/repo/commits/'],
  ])('builds the commit URL base for %s', (repositoryUrl, expected) => {
    expect(buildCommitUrlBase(repositoryUrl)).toStrictEqual({ ok: true, base: expected });
  });

  it.each([
    ['https://gitlab.com/owner/repo', 'gitlab.com'],
    ['https://github.example.com/owner/repo', 'github.example.com'],
    ['https://www.github.com/owner/repo', 'www.github.com'],
    ['https://Git.Example.com:8443/owner/repo', 'git.example.com'],
    ['https://constructor/owner/repo', 'constructor'],
  ])('reports the host of an unsupported repository URL: %s', (repositoryUrl, host) => {
    expect(buildCommitUrlBase(repositoryUrl)).toStrictEqual({ ok: false, host });
  });
});
