import { describe, expect, it } from 'vitest';

import { composeRepoUrls } from '../composeRepoUrls.ts';

describe(composeRepoUrls, () => {
  it.each([
    ['an https URL', 'https://bitbucket.org/acme/workshop'],
    ['an https URL with userinfo and .git', 'https://user@bitbucket.org/acme/workshop.git'],
    // eslint-disable-next-line unicorn/prefer-https -- an http remote is the case under test.
    ['an http URL', 'http://bitbucket.org/acme/workshop'],
    ['a URL with a trailing slash', 'https://bitbucket.org/acme/workshop/'],
    ['an uppercase host', 'https://BitBucket.org/acme/workshop'],
    ['an scp-style SSH remote', 'git@bitbucket.org:acme/workshop.git'],
    ['an ssh:// remote', 'ssh://git@bitbucket.org/acme/workshop'],
    ['an ssh:// remote with a port', 'ssh://git@bitbucket.org:7999/acme/workshop'],
  ])('composes the https forms from %s', (_label, remoteUrl) => {
    expect(composeRepoUrls(remoteUrl)).toStrictEqual([
      'https://bitbucket.org/acme/workshop',
      'https://bitbucket.org/acme/workshop.git',
    ]);
  });

  it.each([
    ['an absolute local path', '/srv/git/workshop.git'],
    ['a relative local path', '../workshop'],
    ['a URL without a path', 'https://bitbucket.org/'],
    ['an empty string', ''],
  ])('composes nothing from %s', (_label, remoteUrl) => {
    expect(composeRepoUrls(remoteUrl)).toStrictEqual([]);
  });
});
