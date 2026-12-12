import { describe, expect, it } from 'vitest';

import { deriveRepoName } from '../deriveRepoName.ts';

describe(deriveRepoName, () => {
  it.each([
    ['git@github.com:owner/name.git', 'name'],
    ['https://github.com/owner/name', 'name'],
    ['ssh://git@host:22/owner/name.git/', 'name'],
    ['/srv/git/name.git', 'name'],
  ])('reads the name from %s', (url, name) => {
    expect(deriveRepoName(url)).toBe(name);
  });

  it.each(['', '/', '.git'])('returns undefined for %j, which has no name', (url) => {
    expect(deriveRepoName(url)).toBeUndefined();
  });
});
