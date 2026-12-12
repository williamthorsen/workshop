import type { IssueSummary } from '@williamthorsen/toolbelt.atlassian/candidate';

import { formatRelativeAge } from './formatRelativeAge.ts';

const SUMMARY_WIDTH = 60;

/** The columns in their order, each naming the row field that it shows. */
const COLUMNS: readonly Column[] = [
  { field: 'key', header: 'KEY' },
  { field: 'summary', header: 'SUMMARY' },
  { field: 'status', header: 'STATUS' },
  { field: 'parent', header: 'PARENT', optional: true },
  { field: 'blockers', header: 'BLOCKERS', optional: true },
  { field: 'repos', header: 'REPOS', optional: true },
  { field: 'updated', header: 'UPDATED' },
];

/**
 * Renders a header row and one line per work item, each column padded to the wider of its header and its widest
 * cell. A key is marked with ☂ when its work item has children, and a summary longer than 60 characters is cut to
 * end in `…`. The PARENT, BLOCKERS, and REPOS columns are absent when none of the listed work items has a value for
 * them, and an empty cell reads `-`. An empty listing renders as an empty string.
 *
 * @internal
 */
export function renderIssueList(
  summaries: readonly IssueSummary[],
  now: number,
  reposByKey: ReadonlyMap<string, readonly string[]> = new Map(),
): string {
  if (summaries.length === 0) return '';

  const rows = summaries.map((item) => buildRow(item, now, reposByKey.get(item.key) ?? []));
  const columns = COLUMNS.filter(
    ({ field, optional = false }) => !optional || rows.some((row) => row[field] !== ''),
  ).map((column) => ({
    ...column,
    width: Math.max(column.header.length, ...rows.map((row) => fillCell(row[column.field]).length)),
  }));

  const header = columns.map(({ header: text, width }) => text.padEnd(width));
  const lines = rows.map((row) => columns.map(({ field, width }) => fillCell(row[field]).padEnd(width)));

  return [header, ...lines].map((cells) => cells.join('  ').trimEnd()).join('\n');
}

// region | Helpers

interface Column {
  readonly field: keyof Row;
  readonly header: string;
  readonly optional?: boolean;
}

/** One work item's cells, each empty when the work item has no value for it. */
interface Row {
  readonly blockers: string;
  readonly key: string;
  readonly parent: string;
  readonly repos: string;
  readonly status: string;
  readonly summary: string;
  readonly updated: string;
}

/** Builds a work item's cells from its summary, its repos, and the current time. */
function buildRow(item: IssueSummary, now: number, repos: readonly string[]): Row {
  return {
    blockers: item.blockers.join(', '),
    key: item.hasChildren ? `${item.key} ☂` : item.key,
    parent: item.parent ?? '',
    repos: repos.join(', '),
    status: item.status,
    summary: truncate(collapseLineBreaks(item.summary), SUMMARY_WIDTH),
    updated: formatRelativeAge(item.updated, now) ?? '',
  };
}

/** Joins the lines of a summary with single spaces, so that each work item stays on one line. */
function collapseLineBreaks(text: string): string {
  return text.replaceAll(/\s*[\r\n]+\s*/g, ' ').trim();
}

/** Shows an empty cell as `-`, so that every column of a line has a value. */
function fillCell(text: string): string {
  return text === '' ? '-' : text;
}

/** Cuts a text longer than `width` code points to `width`, the last of them `…`, without splitting a code point. */
function truncate(text: string, width: number): string {
  const codePoints = Array.from(text);

  return codePoints.length > width ? `${codePoints.slice(0, width - 1).join('')}…` : text;
}

// endregion | Helpers
