import type { IssueSummary } from '@williamthorsen/toolbelt.atlassian/candidate';
import { describe, expect, it } from 'vitest';

import { renderIssueList } from '../renderIssueList.ts';

describe(renderIssueList, () => {
  it('aligns the status and summary columns on the widest key and status', () => {
    expect(
      renderIssueList([
        buildSummary('PROJ-10', 'To Do', 'Add a listing'),
        buildSummary('PROJ-9', 'In Progress', 'Fix the parser'),
      ]),
    ).toBe(['PROJ-10  To Do        Add a listing', 'PROJ-9   In Progress  Fix the parser'].join('\n'));
  });

  it('keeps a summary that spans several lines on one line', () => {
    expect(renderIssueList([buildSummary('PROJ-1', 'Done', 'First line\r\n  second line\n')])).toBe(
      'PROJ-1  Done  First line second line',
    );
  });

  it('leaves no trailing space after an empty summary', () => {
    expect(renderIssueList([buildSummary('PROJ-1', 'Done', '')])).toBe('PROJ-1  Done');
  });

  it('adds a repo column between status and summary, padded for a work item without repos', () => {
    expect(
      renderIssueList(
        [buildSummary('PROJ-2', 'To Do', 'Second'), buildSummary('PROJ-1', 'To Do', 'First')],
        new Map([['PROJ-1', ['workshop', 'toolbelt']]]),
      ),
    ).toBe([`PROJ-2  To Do  ${' '.repeat(17)}  Second`, 'PROJ-1  To Do  workshop,toolbelt  First'].join('\n'));
  });

  it('omits the repo column when none of the listed work items has repos', () => {
    expect(renderIssueList([buildSummary('PROJ-1', 'Done', 'First')], new Map([['PROJ-9', ['workshop']]]))).toBe(
      'PROJ-1  Done  First',
    );
  });

  it('renders an empty listing as an empty string', () => {
    expect(renderIssueList([])).toBe('');
  });
});

// region | Helpers
/** Builds a summary without relationships, updated at a fixed instant. */
function buildSummary(key: string, status: string, summary: string): IssueSummary {
  return {
    blockers: [],
    customFields: {},
    hasChildren: false,
    key,
    status,
    summary,
    updated: '2026-12-01T10:00:00.000+0000',
  };
}
// endregion | Helpers
