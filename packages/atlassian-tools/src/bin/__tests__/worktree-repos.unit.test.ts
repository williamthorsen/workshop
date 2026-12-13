import { describe, expect, it } from 'vitest';

import type { RegistryListing } from '../registry-effects.ts';
import { buildWorktreeIndex, type WorktreeEffects } from '../worktree-repos.ts';

const REGISTRY: RegistryListing = {
  repos: [
    { name: 'workshop', path: '~/repos/workshop' },
    { name: 'toolbelt', path: '/abs/toolbelt' },
  ],
};

describe(buildWorktreeIndex, () => {
  it('maps each key to every registered repo with a worktree on a branch that encodes it', () => {
    const effects = createEffects({
      '/abs/toolbelt': ['main', 'PROJ-4_cache'],
      '/home/repos/workshop': ['main', 'PROJ-4', 'proj-7/thing', 'feature/PROJ-9.2'],
    });

    expect(buildWorktreeIndex(effects, 'PROJ')).toStrictEqual({
      index: new Map([
        ['PROJ-4', ['workshop', 'toolbelt']],
        ['PROJ-7', ['workshop']],
        ['PROJ-9', ['workshop']],
      ]),
    });
  });

  it('ignores bare-numeric refs, other projects, longer numbers, and refs inside a segment', () => {
    const effects = createEffects({
      '/abs/toolbelt': [],
      '/home/repos/workshop': ['1065', 'OTHER-4', 'PROJ-42', 'fix-PROJ-4'],
    });

    expect(buildWorktreeIndex(effects, 'PROJ')).toStrictEqual({ index: new Map([['PROJ-42', ['workshop']]]) });
  });

  it('yields an empty index for a project key that a branch cannot encode', () => {
    const effects = createEffects({ '/home/repos/workshop': ['MY_PROJ-4'] });

    expect(buildWorktreeIndex(effects, 'MY_PROJ')).toStrictEqual({ index: new Map() });
  });

  it('returns the reason when the registry cannot be listed', () => {
    const effects = { ...createEffects({}), listRegisteredRepos: () => ({ failure: 'thor-repo is not on PATH' }) };

    expect(buildWorktreeIndex(effects, 'PROJ')).toStrictEqual({ failure: 'thor-repo is not on PATH' });
  });
});

// region | Helpers

/** Builds effects over the registry above and the branches of the worktrees at each directory. */
function createEffects(worktrees: Record<string, readonly string[]>): WorktreeEffects {
  return {
    homeDir: () => '/home',
    listRegisteredRepos: () => REGISTRY,
    listWorktreeBranches: (dir) => worktrees[dir] ?? [],
  };
}

// endregion | Helpers
