import { describe, expect, it } from 'vitest';

import { composeIssueListJql } from '../composeIssueListJql.ts';

describe(composeIssueListJql, () => {
  it('lists the open work items of a project, newest first', () => {
    expect(composeIssueListJql({ projectKey: 'PROJ', state: 'open' })).toBe(
      'project = "PROJ" AND statusCategory != Done ORDER BY created DESC',
    );
  });

  it('keeps only the Done status category for closed work items', () => {
    expect(composeIssueListJql({ projectKey: 'PROJ', state: 'closed' })).toBe(
      'project = "PROJ" AND statusCategory = Done ORDER BY created DESC',
    );
  });

  it('applies no status clause for all work items', () => {
    expect(composeIssueListJql({ projectKey: 'PROJ', state: 'all' })).toBe('project = "PROJ" ORDER BY created DESC');
  });

  it('holds the listing to the given keys after the status clause', () => {
    expect(composeIssueListJql({ projectKey: 'PROJ', repo: { keys: ['PROJ-1', 'PROJ-7'] }, state: 'open' })).toBe(
      'project = "PROJ" AND statusCategory != Done AND key in ("PROJ-1", "PROJ-7") ORDER BY created DESC',
    );
  });

  it("ORs the keys with a match on the repo field's number", () => {
    const field = { fieldId: 'customfield_10042', operator: '=', repo: 'workshop' } as const;

    expect(composeIssueListJql({ projectKey: 'PROJ', repo: { field, keys: ['PROJ-1'] }, state: 'all' })).toBe(
      'project = "PROJ" AND (key in ("PROJ-1") OR cf[10042] = "workshop") ORDER BY created DESC',
    );
  });

  it('holds the listing to the repo field alone when there are no keys', () => {
    const field = { fieldId: 'customfield_7', operator: '~', repo: 'workshop' } as const;

    expect(composeIssueListJql({ projectKey: 'PROJ', repo: { field, keys: [] }, state: 'all' })).toBe(
      'project = "PROJ" AND cf[7] ~ "workshop" ORDER BY created DESC',
    );
  });

  it('refuses a repo predicate without keys or a field, which JQL cannot express', () => {
    expect(() => composeIssueListJql({ projectKey: 'PROJ', repo: { keys: [] }, state: 'open' })).toThrow(RangeError);
  });

  it('escapes a quote or backslash in a value rather than ending the string', () => {
    expect(composeIssueListJql({ projectKey: String.raw`A"B\C`, state: 'all' })).toBe(
      String.raw`project = "A\"B\\C" ORDER BY created DESC`,
    );
  });
});
