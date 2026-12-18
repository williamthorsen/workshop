import { describe, expect, it } from 'vitest';

import { normalizeRemoteUrl } from '../normalize-remote-url.ts';

describe(normalizeRemoteUrl, () => {
  it.each([
    ['https://github.com/owner/repo.git', 'https://github.com/owner/repo'],
    ['https://github.com/owner/repo', 'https://github.com/owner/repo'],
    ['https://github.com/owner/repo/', 'https://github.com/owner/repo'],
    ['https://github.com/owner/repo.git/', 'https://github.com/owner/repo'],
    ['https://user:token@github.com/owner/repo.git', 'https://github.com/owner/repo'],
    ['https://git.example.com:8443/owner/repo.git', 'https://git.example.com:8443/owner/repo'],
    // eslint-disable-next-line unicorn/prefer-https -- the case asserts that an http URL keeps its scheme.
    ['http://git.example.com/owner/repo.git', 'http://git.example.com/owner/repo'],
    // eslint-disable-next-line unicorn/prefer-https -- the case asserts that an http URL keeps its scheme.
    ['http://git.example.com:80/owner/repo', 'http://git.example.com:80/owner/repo'],
    ['HTTPS://GitHub.com/owner/repo.git', 'https://GitHub.com/owner/repo'],
    ['https://github.com/owner/repo.git?ref=main#readme', 'https://github.com/owner/repo'],
  ])('keeps the scheme and port of a web URL: %s', (url, expected) => {
    expect(normalizeRemoteUrl(url)).toBe(expected);
  });

  it.each([
    ['ssh://git@github.com/owner/repo.git', 'https://github.com/owner/repo'],
    ['ssh://git@github.com:22/owner/repo.git', 'https://github.com/owner/repo'],
    ['git+ssh://git@github.com/owner/repo.git', 'https://github.com/owner/repo'],
    ['ssh+git://git@github.com/owner/repo.git', 'https://github.com/owner/repo'],
    ['git://github.com:9418/owner/repo.git', 'https://github.com/owner/repo'],
    ['ssh://git@[::1]:22/owner/repo.git', 'https://[::1]/owner/repo'],
    ['ssh://git@github.com//owner/repo.git', 'https://github.com/owner/repo'],
  ])('converts an SSH or git URL to https: %s', (url, expected) => {
    expect(normalizeRemoteUrl(url)).toBe(expected);
  });

  it.each([
    ['git@github.com:owner/repo.git', 'https://github.com/owner/repo'],
    ['github.com:owner/repo', 'https://github.com/owner/repo'],
    ['git@github.com:/owner/repo.git', 'https://github.com/owner/repo'],
    ['git@[::1]:owner/repo.git', 'https://[::1]/owner/repo'],
  ])('converts the scp-like form to https: %s', (url, expected) => {
    expect(normalizeRemoteUrl(url)).toBe(expected);
  });

  it.each([
    '/srv/git/repo.git',
    './repo',
    '../repo',
    '~/repos/repo.git',
    'repo',
    'dir/with:colon',
    'file:///srv/git/repo.git',
    'ftp://example.com/repo.git',
    'git@github.com:',
    'https://github.com/',
    'https:///owner/repo',
    '',
  ])('returns undefined for a URL that is not a browsable network URL: %j', (url) => {
    expect(normalizeRemoteUrl(url)).toBeUndefined();
  });
});
