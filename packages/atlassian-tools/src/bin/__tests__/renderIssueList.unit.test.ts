import { describe, expect, it } from 'vitest';

import { renderIssueList } from '../renderIssueList.ts';

describe(renderIssueList, () => {
  it('aligns the status and summary columns on the widest key and status', () => {
    expect(
      renderIssueList([
        { key: 'PROJ-10', status: 'To Do', summary: 'Add a listing' },
        { key: 'PROJ-9', status: 'In Progress', summary: 'Fix the parser' },
      ]),
    ).toBe(['PROJ-10  To Do        Add a listing', 'PROJ-9   In Progress  Fix the parser'].join('\n'));
  });

  it('keeps a summary that spans several lines on one line', () => {
    expect(renderIssueList([{ key: 'PROJ-1', status: 'Done', summary: 'First line\r\n  second line\n' }])).toBe(
      'PROJ-1  Done  First line second line',
    );
  });

  it('leaves no trailing space after an empty summary', () => {
    expect(renderIssueList([{ key: 'PROJ-1', status: 'Done', summary: '' }])).toBe('PROJ-1  Done');
  });

  it('adds a repo column between status and summary, padded for a work item without repos', () => {
    expect(
      renderIssueList(
        [
          { key: 'PROJ-2', status: 'To Do', summary: 'Second' },
          { key: 'PROJ-1', status: 'To Do', summary: 'First' },
        ],
        new Map([['PROJ-1', ['workshop', 'toolbelt']]]),
      ),
    ).toBe([`PROJ-2  To Do  ${' '.repeat(17)}  Second`, 'PROJ-1  To Do  workshop,toolbelt  First'].join('\n'));
  });

  it('omits the repo column when none of the listed work items has repos', () => {
    expect(
      renderIssueList([{ key: 'PROJ-1', status: 'Done', summary: 'First' }], new Map([['PROJ-9', ['workshop']]])),
    ).toBe('PROJ-1  Done  First');
  });

  it('renders an empty listing as an empty string', () => {
    expect(renderIssueList([])).toBe('');
  });
});
