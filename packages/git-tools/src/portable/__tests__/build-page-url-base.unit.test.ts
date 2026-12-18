import { describe, expect, it } from 'vitest';

import { buildPageUrlBase } from '../build-page-url-base.ts';

describe(buildPageUrlBase, () => {
  it.each([
    ['https://github.com/owner/repo', 'https://github.com/owner/repo/commit/'],
    ['https://GitHub.com/owner/repo', 'https://GitHub.com/owner/repo/commit/'],
    ['https://github.com:443/owner/repo', 'https://github.com:443/owner/repo/commit/'],
    ['https://bitbucket.org/workspace/repo', 'https://bitbucket.org/workspace/repo/commits/'],
    ['https://BITBUCKET.ORG/workspace/repo', 'https://BITBUCKET.ORG/workspace/repo/commits/'],
  ])('builds the commit URL base for %s', (repositoryUrl, expected) => {
    expect(buildPageUrlBase(repositoryUrl, 'commit')).toStrictEqual({ ok: true, base: expected });
  });

  it.each([
    ['https://github.com/owner/repo', 'https://github.com/owner/repo/tree/'],
    ['https://GitHub.com:443/owner/repo', 'https://GitHub.com:443/owner/repo/tree/'],
    ['https://bitbucket.org/workspace/repo', 'https://bitbucket.org/workspace/repo/branch/'],
    ['https://BITBUCKET.ORG/workspace/repo', 'https://BITBUCKET.ORG/workspace/repo/branch/'],
  ])('builds the branch URL base for %s', (repositoryUrl, expected) => {
    expect(buildPageUrlBase(repositoryUrl, 'branch')).toStrictEqual({ ok: true, base: expected });
  });

  it.each([
    ['https://gitlab.com/owner/repo', 'gitlab.com'],
    ['https://github.example.com/owner/repo', 'github.example.com'],
    ['https://www.github.com/owner/repo', 'www.github.com'],
    ['https://Git.Example.com:8443/owner/repo', 'git.example.com'],
    ['https://constructor/owner/repo', 'constructor'],
  ])('reports the host of an unsupported repository URL: %s', (repositoryUrl, host) => {
    expect(buildPageUrlBase(repositoryUrl, 'commit')).toStrictEqual({ ok: false, host });
    expect(buildPageUrlBase(repositoryUrl, 'branch')).toStrictEqual({ ok: false, host });
  });
});
