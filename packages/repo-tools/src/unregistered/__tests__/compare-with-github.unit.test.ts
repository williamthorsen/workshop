import { describe, expect, it } from 'vitest';

import type { GitHubOwnerLister, OwnerRepo } from '../../github/github-repo.ts';
import type { RegistryContents, RegistryData } from '../../registry/load-registry.ts';
import { compareWithGitHub } from '../compare-with-github.ts';

describe(compareWithGitHub, () => {
  it('reports unregistered repos, stale exemptions, and owners that cannot be listed', () => {
    const registry: RegistryContents = {
      entries: [entry('owner/alpha'), entry('other/app'), entry(undefined)],
      exempt: [
        { reason: 'Archived.', repo: 'owner/old' },
        { reason: 'Kept.', repo: 'owner/kept' },
      ],
    };
    const listings: Record<string, OwnerRepo[] | string> = {
      other: 'HTTP 403',
      owner: [listed('owner/alpha'), listed('owner/new'), listed('owner/kept'), listed('owner/old', true)],
    };
    const listOwnerRepos: GitHubOwnerLister = (owner) => listings[owner] ?? [];

    expect(compareWithGitHub(registry, listOwnerRepos)).toStrictEqual({
      failures: [{ owner: 'other', reason: 'HTTP 403' }],
      staleExemptions: [{ problem: 'archived', reason: 'Archived.', repo: 'owner/old' }],
      unregistered: ['owner/new'],
    });
  });

  it('lists each owner once regardless of case', () => {
    const owners: string[] = [];
    const registry: RegistryContents = { entries: [entry('Owner/alpha'), entry('owner/beta')], exempt: [] };

    compareWithGitHub(registry, (owner) => {
      owners.push(owner);
      return [];
    });

    expect(owners).toStrictEqual(['Owner']);
  });
});

// region | Helpers

/** Returns a registry entry that names only `repo`. */
function entry(repo: string | undefined): RegistryData {
  return {
    formerPaths: [],
    name: repo,
    path: undefined,
    prefix: undefined,
    repo,
    runner: undefined,
    stack: [],
    tags: [],
    visibility: undefined,
  };
}

/** Returns a repo as `gh repo list` reports it. */
function listed(repo: string, isArchived = false): OwnerRepo {
  return { isArchived, repo };
}

// endregion | Helpers
