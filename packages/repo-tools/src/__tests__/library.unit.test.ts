import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { REGISTRY } from '../commands/test-utils/registry-fixtures.ts';
import { compareWithGitHub, type GitHubOwnerLister, loadRegistryContents, type OwnerRepo } from '../index.ts';

describe('the main entry', () => {
  it('produces the result of `unregistered --json` from a named file and a supplied lister', () => {
    using home = createTempTree(
      {
        '.config/repos.local.yaml': 'exempt:\n  owner/new: Would hide the gap if read.\n',
        'repos.yaml': `exempt:\n  owner/old: Archived.\n${REGISTRY}`,
      },
      { prefix: 'repo-tools-' },
    );
    const listing: OwnerRepo[] = ['owner/alpha', 'owner/beta', 'owner/gamma', 'owner/new'].map((repo) => ({
      isArchived: false,
      repo,
    }));
    listing.push({ isArchived: true, repo: 'owner/old' });
    const listOwnerRepos: GitHubOwnerLister = (owner) => (owner === 'owner' ? listing : []);

    const registry = loadRegistryContents({ file: home.resolve('repos.yaml'), home: home.dir, localFile: false });

    expect(compareWithGitHub(registry, listOwnerRepos)).toStrictEqual({
      failures: [],
      staleEntries: [],
      staleExemptions: [{ problem: 'archived', reason: 'Archived.', repo: 'owner/old' }],
      unregistered: ['owner/new'],
    });
  });
});
