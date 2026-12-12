import type { IssueSummary } from '@williamthorsen/toolbelt.atlassian/candidate';
import { describe, expect, it } from 'vitest';

import { renderIssueList } from '../renderIssueList.ts';

const NOW = Date.parse('2026-12-03T10:00:00.000Z');

describe(renderIssueList, () => {
  it('aligns every column under a header row', () => {
    expect(
      renderIssueList(
        [buildSummary({ key: 'PROJ-10', summary: 'Add a listing' }), buildSummary({ key: 'PROJ-9', status: 'Done' })],
        NOW,
      ),
    ).toBe(
      [
        'KEY      SUMMARY        STATUS  UPDATED',
        'PROJ-10  Add a listing  To Do   ~2d ago',
        'PROJ-9   Fix it         Done    ~2d ago',
      ].join('\n'),
    );
  });

  it('marks a work item that has children with ☂ after its key', () => {
    expect(renderIssueList([buildSummary({ hasChildren: true, key: 'PROJ-1' }), buildSummary()], NOW)).toBe(
      [
        'KEY       SUMMARY  STATUS  UPDATED',
        'PROJ-1 ☂  Fix it   To Do   ~2d ago',
        'PROJ-2    Fix it   To Do   ~2d ago',
      ].join('\n'),
    );
  });

  it('shows the parent, the open blockers, and the repos, with - for a work item without them', () => {
    expect(
      renderIssueList(
        [buildSummary({ blockers: ['PROJ-7', 'PROJ-8'], key: 'PROJ-3', parent: 'PROJ-1' }), buildSummary()],
        NOW,
        new Map([['PROJ-3', ['workshop', 'toolbelt']]]),
      ),
    ).toBe(
      [
        'KEY     SUMMARY  STATUS  PARENT  BLOCKERS        REPOS               UPDATED',
        'PROJ-3  Fix it   To Do   PROJ-1  PROJ-7, PROJ-8  workshop, toolbelt  ~2d ago',
        'PROJ-2  Fix it   To Do   -       -               -                   ~2d ago',
      ].join('\n'),
    );
  });

  it.each([
    ['PARENT', { parent: 'PROJ-1' }, undefined],
    ['BLOCKERS', { blockers: ['PROJ-7'] }, undefined],
    ['REPOS', {}, new Map([['PROJ-2', ['workshop']]])],
  ])('shows %s only when some work item has a value for it', (header, fields, repos) => {
    expect(renderIssueList([buildSummary()], NOW)).not.toContain(header);
    expect(renderIssueList([buildSummary(fields)], NOW, repos)).toContain(header);
  });

  it('ignores repos recorded for a work item that is not listed', () => {
    expect(renderIssueList([buildSummary()], NOW, new Map([['PROJ-9', ['workshop']]]))).not.toContain('REPOS');
  });

  it('cuts a summary longer than 60 characters to end in …', () => {
    const line = renderIssueList([buildSummary({ summary: 'x'.repeat(61) })], NOW).split('\n', 2)[1];

    expect(line).toBe(`PROJ-2  ${'x'.repeat(59)}…  To Do   ~2d ago`);
  });

  it('cuts a summary between code points, keeping an emoji whole', () => {
    const line = renderIssueList([buildSummary({ summary: `${'x'.repeat(58)}🚀${'y'.repeat(5)}` })], NOW).split(
      '\n',
      2,
    )[1];

    expect(line).toBe(`PROJ-2  ${'x'.repeat(58)}🚀…  To Do   ~2d ago`);
  });

  it('keeps a summary that spans several lines on one line', () => {
    expect(renderIssueList([buildSummary({ summary: 'First line\r\n  second line\n' })], NOW)).toContain(
      'PROJ-2  First line second line  To Do',
    );
  });

  it('shows - for an empty summary and for an update time that does not parse', () => {
    expect(renderIssueList([buildSummary({ summary: '', updated: 'yesterday' })], NOW).split('\n', 2)[1]).toBe(
      'PROJ-2  -        To Do   -',
    );
  });

  it('renders an empty listing as an empty string', () => {
    expect(renderIssueList([], NOW)).toBe('');
  });
});

// region | Helpers
/** Builds an open summary without relationships, updated two days before `NOW`, with `fields` overriding it. */
function buildSummary(fields: Partial<IssueSummary> = {}): IssueSummary {
  return {
    blockers: [],
    customFields: {},
    hasChildren: false,
    key: 'PROJ-2',
    status: 'To Do',
    summary: 'Fix it',
    updated: '2026-12-01T10:00:00.000+0000',
    ...fields,
  };
}
// endregion | Helpers
