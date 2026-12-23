import { describe, expect, it } from 'vitest';

import {
  findLayoutProblem,
  findStaleEntryProblem,
  parseVariableEntries,
  type VariableEntry,
  type VariableTarget,
} from '../variableLayout.ts';

const TARGET: VariableTarget = { name: 'TOKEN', project: 'web', scope: 'team' };
const BOTH: VariableEntry = { createdAt: 1, gitBranch: undefined, targets: ['production', 'preview'], updatedAt: 5 };

describe(findLayoutProblem, () => {
  it.each([
    ['no entry', []],
    ['one entry for Production and Preview', [BOTH]],
    ['an entry for Development alone beside it', [BOTH, { ...BOTH, targets: ['development'] }]],
  ])('accepts %s', (_label, entries: VariableEntry[]) => {
    expect(findLayoutProblem(entries, TARGET)).toBeUndefined();
  });

  it('refuses an entry for one Git branch, naming the removal with the branch and the team', () => {
    expect(findLayoutProblem([{ ...BOTH, gitBranch: 'staging', targets: ['preview'] }], TARGET)).toBe(
      'TOKEN in web has an entry for [preview] on branch staging, which one write for Production and Preview cannot ' +
        'replace; remove them with vercel env rm TOKEN --environment preview --git-branch staging --project web ' +
        '--scope team, then run the command again',
    );
  });

  it('refuses an entry that also covers Development', () => {
    expect(findLayoutProblem([{ ...BOTH, targets: ['production', 'preview', 'development'] }], TARGET)).toContain(
      'has an entry for [production, preview, development]',
    );
  });
});

describe(findStaleEntryProblem, () => {
  it('accepts one entry whose update time changed', () => {
    expect(findStaleEntryProblem([{ ...BOTH, updatedAt: 6 }], 5, TARGET)).toBeUndefined();
  });

  it('accepts a new entry where none existed', () => {
    expect(findStaleEntryProblem([BOTH], undefined, TARGET)).toBeUndefined();
  });

  it.each([
    ['an unchanged update time', [BOTH], 'an entry for [production, preview]'],
    ['no entry', [], 'no entry for Production or Preview'],
  ])('refuses %s', (_label, entries: VariableEntry[], described) => {
    expect(findStaleEntryProblem(entries, 5, TARGET)).toBe(
      `could not confirm that TOKEN in web holds the new value: vercel env ls lists ${described}`,
    );
  });
});

describe(parseVariableEntries, () => {
  it("reads the variable's entries and skips the others and the malformed ones", () => {
    const stdout = JSON.stringify({
      envs: [
        { createdAt: 1, key: 'TOKEN', target: ['production', 'preview'], updatedAt: 2 },
        { createdAt: 1, gitBranch: 'staging', key: 'TOKEN', target: ['preview'], updatedAt: 3 },
        { createdAt: 1, key: 'OTHER', target: ['production'], updatedAt: 4 },
        { key: 'TOKEN', target: ['production'] },
      ],
    });

    expect(parseVariableEntries(stdout, 'TOKEN')).toStrictEqual([
      { createdAt: 1, gitBranch: undefined, targets: ['production', 'preview'], updatedAt: 2 },
      { createdAt: 1, gitBranch: 'staging', targets: ['preview'], updatedAt: 3 },
    ]);
  });

  it.each(['not json', '[]', '{"envs":{}}'])('returns undefined for %s', (stdout) => {
    expect(parseVariableEntries(stdout, 'TOKEN')).toBeUndefined();
  });
});
