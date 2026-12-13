import { describe, expect, it } from 'vitest';

import type { OwnerRepo } from '../../github/github-repo.ts';
import { CURRENT_CLONES, REGISTRY } from '../test-utils/registry-fixtures.ts';
import { buildRegistryRunner } from '../test-utils/registry-runner.ts';

const REGISTERED: OwnerRepo[] = [listed('owner/alpha'), listed('owner/beta'), listed('owner/gamma')];

const run = buildRegistryRunner({ clones: CURRENT_CLONES, owners: { owner: REGISTERED }, registry: REGISTRY });

describe('unregistered', () => {
  it('prints nothing and exits 0 when the registry names every unarchived repo', async () => {
    const { result } = await run(['unregistered'], {
      owners: { owner: [...REGISTERED, listed('owner/old', true)] },
    });
    expect(result).toStrictEqual({ status: 0, stderr: '', stdout: '' });
  });

  it('prints each unarchived, unexempted repo that no entry names, sorted, and exits 1', async () => {
    const { result } = await run(['unregistered'], {
      owners: {
        owner: [
          listed('owner/zeta'),
          listed('owner/ALPHA'),
          listed('owner/fork-of-beta'),
          listed('owner/old', true),
          listed('owner/kept'),
          listed('owner/beta'),
          listed('owner/gamma'),
        ],
      },
      registry: `exempt:\n  Owner/Kept: Kept for reference.\n${REGISTRY}`,
    });
    expect(result).toStrictEqual({ status: 1, stderr: '', stdout: 'owner/fork-of-beta\nowner/zeta' });
  });

  it('prints the result as JSON under --json, keeping the reports on stderr', async () => {
    const { result } = await run(['unregistered', '--json'], {
      owners: { owner: [...REGISTERED, listed('owner/new'), listed('owner/old', true)] },
      registry: `exempt:\n  owner/old: Archived.\n${REGISTRY}`,
    });
    expect(JSON.parse(result.stdout)).toStrictEqual({
      failures: [],
      staleEntries: [],
      staleExemptions: [{ problem: 'archived', reason: 'Archived.', repo: 'owner/old' }],
      unregistered: ['owner/new'],
    });
    expect(result.stderr).toBe('thor-repo: exempt owner/old is archived');
    expect(result.status).toBe(1);
  });

  it('reports each stale exemption, in repo order, and exits 1', async () => {
    const { result } = await run(['unregistered'], {
      owners: { owner: [...REGISTERED, listed('owner/old', true)] },
      registry: `exempt:\n  owner/old: Archived.\n  owner/gone: Deleted.\n  owner/beta: Registered.\n  someone/app: Elsewhere.\n${REGISTRY}`,
    });
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      [
        'thor-repo: exempt owner/beta is registered',
        'thor-repo: exempt owner/gone does not exist on GitHub or is not visible to gh',
        'thor-repo: exempt owner/old is archived',
        'thor-repo: exempt someone/app belongs to an owner that no entry names',
      ].join('\n'),
    );
    expect(result.status).toBe(1);
  });

  it('reports each entry whose repo its owner does not list, in repo order, and exits 1', async () => {
    const options = {
      owners: { owner: [listed('owner/alpha'), listed('owner/beta-renamed'), listed('owner/gamma')] },
      registry: `${REGISTRY}  - path: ~/repos/gone\n    repo: owner/gone\n`,
    };
    const { result } = await run(['unregistered'], options);
    expect(result).toStrictEqual({
      status: 1,
      stderr: [
        'thor-repo: entry beta names owner/beta, which does not exist on GitHub or is not visible to gh',
        'thor-repo: an entry names owner/gone, which does not exist on GitHub or is not visible to gh',
      ].join('\n'),
      stdout: 'owner/beta-renamed',
    });

    const { result: jsonResult } = await run(['unregistered', '--json'], options);
    expect(JSON.parse(jsonResult.stdout)).toMatchObject({
      staleEntries: [{ name: 'beta', repo: 'owner/beta' }, { repo: 'owner/gone' }],
    });
  });

  it('exits 1 when a stale entry is its only finding', async () => {
    const { result } = await run(['unregistered'], {
      registry: `${REGISTRY}  - path: ~/repos/gone\n    repo: owner/gone\n`,
    });
    expect(result).toStrictEqual({
      status: 1,
      stderr: 'thor-repo: an entry names owner/gone, which does not exist on GitHub or is not visible to gh',
      stdout: '',
    });
  });

  it('reports an owner that cannot be listed, still reports the others, and leaves its exemptions unjudged', async () => {
    const { result } = await run(['unregistered', '--json'], {
      owners: { owner: [...REGISTERED, listed('owner/new')] },
      registry: `exempt:\n  other/gone: Unjudged.\n${REGISTRY}  - name: delta\n    path: ~/repos/delta\n    repo: other/delta\n`,
    });
    expect(JSON.parse(result.stdout)).toStrictEqual({
      failures: [{ owner: 'other', reason: 'no such owner' }],
      staleEntries: [],
      staleExemptions: [],
      unregistered: ['owner/new'],
    });
    expect(result.stderr).toBe('thor-repo: cannot list the repos of other: no such owner');
    expect(result.status).toBe(1);
  });

  it('lists each owner once, under the spelling of its first entry', async () => {
    // The fake lister fails for `Owner`, so a second listing would add a failure and repeat `owner/new`.
    const { result } = await run(['unregistered'], {
      owners: { owner: [...REGISTERED, listed('owner/DELTA'), listed('owner/new')] },
      registry: `${REGISTRY}  - name: delta\n    path: ~/repos/delta\n    repo: Owner/delta\n`,
    });
    expect(result).toStrictEqual({ status: 1, stderr: '', stdout: 'owner/new' });
  });

  it('counts the entries and exemptions of the local tier', async () => {
    const { result } = await run(['unregistered'], {
      owners: { owner: [...REGISTERED, listed('owner/scratch'), listed('owner/kept')] },
      localRegistry:
        'exempt:\n  owner/kept: Kept.\nrepos:\n  - name: scratch\n    path: ~/repos/scratch\n    repo: owner/scratch\n',
    });
    expect(result).toStrictEqual({ status: 0, stderr: '', stdout: '' });
  });

  it('exits 0 without listing anything for a registry whose entries name no repo', async () => {
    const { result } = await run(['unregistered'], {
      owners: {},
      registry: 'repos:\n  - name: local\n    path: ~/repos/local\n',
    });
    expect(result).toStrictEqual({ status: 0, stderr: '', stdout: '' });
  });

  it('refuses a registry whose exemptions are malformed', async () => {
    const { result } = await run(['unregistered'], { registry: `exempt:\n  app: Why.\n${REGISTRY}` });
    expect(result.stderr).toMatch(/^thor-repo: cannot read the registry .*: exempt: app is not an owner\/name path$/);
    expect(result.status).toBe(1);
  });
});

// region | Helpers

/** Returns a repo as `gh repo list` reports it. */
function listed(repo: string, isArchived = false): OwnerRepo {
  return { isArchived, repo };
}

// endregion | Helpers
