import { describe, expect, it } from 'vitest';

import type { RegistryListing } from '../registry-effects.ts';
import { resolveWorkingRepo, type WorkingRepoEffects } from '../resolveWorkingRepo.ts';

const ORIGIN = 'git@github.com:owner/workshop-old.git';

const REGISTRY: RegistryListing = {
  repos: [
    { name: 'toolbelt', path: '/abs/toolbelt' },
    { name: 'workshop', path: '~/repos/workshop/' },
  ],
};

describe(resolveWorkingRepo, () => {
  it("takes the name of the registry entry whose path is the clone's main worktree", () => {
    const { effects } = createEffects({ origin: ORIGIN, registry: REGISTRY, root: '/home/repos/workshop' });

    expect(resolveWorkingRepo(effects)).toStrictEqual({
      originUrl: ORIGIN,
      registryFailure: undefined,
      repo: { name: 'workshop', source: 'registry' },
    });
  });

  it("falls back to origin's last path segment for a clone that the registry does not list", () => {
    const { effects } = createEffects({ origin: ORIGIN, registry: REGISTRY, root: '/elsewhere/workshop' });

    expect(resolveWorkingRepo(effects).repo).toStrictEqual({ name: 'workshop-old', source: 'origin' });
  });

  it('skips a registry entry whose name is not a repo name', () => {
    const registry = { repos: [{ name: 'two words', path: '/abs/repo' }] };
    const { effects } = createEffects({ origin: ORIGIN, registry, root: '/abs/repo' });

    expect(resolveWorkingRepo(effects).repo).toStrictEqual({ name: 'workshop-old', source: 'origin' });
  });

  it('resolves to no repo for an unregistered clone without origin', () => {
    const { effects } = createEffects({ registry: REGISTRY, root: '/elsewhere/workshop' });

    expect(resolveWorkingRepo(effects)).toStrictEqual({
      originUrl: undefined,
      registryFailure: undefined,
      repo: undefined,
    });
  });

  it('falls back to origin when the registry cannot be listed, and reports why', () => {
    const { effects } = createEffects({
      origin: ORIGIN,
      registry: { failure: 'thor-repo is not on PATH' },
      root: '/home/repos/workshop',
    });

    expect(resolveWorkingRepo(effects)).toStrictEqual({
      originUrl: ORIGIN,
      registryFailure: 'thor-repo is not on PATH',
      repo: { name: 'workshop-old', source: 'origin' },
    });
  });

  it('reports the registry failure when origin is absent too', () => {
    const { effects } = createEffects({ registry: { failure: 'thor-repo is not on PATH' }, root: '/abs/repo' });

    expect(resolveWorkingRepo(effects)).toStrictEqual({
      originUrl: undefined,
      registryFailure: 'thor-repo is not on PATH',
      repo: undefined,
    });
  });

  it('does not read the registry outside a repo', () => {
    const { effects, registryReads } = createEffects({ registry: REGISTRY });

    expect(resolveWorkingRepo(effects).repo).toBeUndefined();
    expect(registryReads()).toBe(0);
  });
});

// region | Helpers

/** Builds the resolver's effects over a fixed working directory, counting the registry reads. */
function createEffects(options: {
  readonly origin?: string;
  readonly registry: RegistryListing;
  readonly root?: string;
}): { readonly effects: WorkingRepoEffects; readonly registryReads: () => number } {
  let reads = 0;

  return {
    effects: {
      cwd: () => '/cwd',
      homeDir: () => '/home',
      listRegisteredRepos: () => {
        reads += 1;

        return options.registry;
      },
      readMainWorktreeRoot: (dir) => (dir === '/cwd' ? options.root : undefined),
      readOriginUrl: (dir) => (dir === '/cwd' ? options.origin : undefined),
    },
    registryReads: () => reads,
  };
}

// endregion | Helpers
