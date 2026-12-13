import type { IssueSummary } from '@williamthorsen/toolbelt.atlassian/candidate';
import { describe, expect, it, vi } from 'vitest';

import { resolveWorkItemRepos } from '../resolveWorkItemRepos.ts';

const FIELD = 'customfield_10042';

describe(resolveWorkItemRepos, () => {
  it('takes the repos from the ledger before the field and the worktrees', () => {
    const readWorktreeIndex = vi.fn(() => new Map([['PROJ-1', ['from-worktree']]]));

    const resolved = resolveWorkItemRepos([buildSummary('PROJ-1', 'from-field')], {
      ledger: new Map([['PROJ-1', ['from-ledger']]]),
      readWorktreeIndex,
      repoFieldId: FIELD,
    });

    expect(resolved).toStrictEqual({ found: new Map(), reposByKey: new Map([['PROJ-1', ['from-ledger']]]) });
    expect(readWorktreeIndex).not.toHaveBeenCalled();
  });

  it('takes the repos from the field when the ledger lacks them, and reports them as found', () => {
    const resolved = resolveWorkItemRepos([buildSummary('PROJ-1', 'a, b')], {
      ledger: new Map([['PROJ-1', []]]),
      readWorktreeIndex: () => new Map([['PROJ-1', ['from-worktree']]]),
      repoFieldId: FIELD,
    });

    expect(resolved.reposByKey).toStrictEqual(new Map([['PROJ-1', ['a', 'b']]]));
    expect(resolved.found).toStrictEqual(new Map([['PROJ-1', ['a', 'b']]]));
  });

  it('falls through to the worktrees when the field names no repo', () => {
    const resolved = resolveWorkItemRepos([buildSummary('PROJ-1', ' , ')], {
      ledger: new Map(),
      readWorktreeIndex: () => new Map([['PROJ-1', ['from-worktree']]]),
      repoFieldId: FIELD,
    });

    expect(resolved.found).toStrictEqual(new Map([['PROJ-1', ['from-worktree']]]));
  });

  it('ignores the field when none is configured', () => {
    const resolved = resolveWorkItemRepos([buildSummary('PROJ-1', 'from-field')], {
      ledger: new Map(),
      readWorktreeIndex: () => new Map(),
    });

    expect(resolved).toStrictEqual({ found: new Map(), reposByKey: new Map() });
  });
});

// region | Helpers

/** Builds a summary whose repo field holds a value. */
function buildSummary(key: string, fieldValue: unknown): IssueSummary<string> {
  return {
    blockers: [],
    customFields: { [FIELD]: fieldValue },
    hasChildren: false,
    key,
    status: 'To Do',
    summary: key,
    updated: '2026-12-01T10:00:00.000+0000',
  };
}

// endregion | Helpers
