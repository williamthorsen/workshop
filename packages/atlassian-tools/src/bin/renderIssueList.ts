import type { IssueSummary } from '@williamthorsen/toolbelt.atlassian/candidate';

/**
 * Renders one line per work item, padding the key, status, and repo columns to their widest value. The repo column
 * lists each work item's repos joined by commas, and is absent when none of the listed work items has a repo. An
 * empty listing renders as an empty string.
 *
 * @internal
 */
export function renderIssueList(
  summaries: readonly IssueSummary[],
  reposByKey: ReadonlyMap<string, readonly string[]> = new Map(),
): string {
  const rows = summaries.map((item) => ({ ...item, repos: (reposByKey.get(item.key) ?? []).join(',') }));
  const keyWidth = Math.max(0, ...rows.map(({ key }) => key.length));
  const statusWidth = Math.max(0, ...rows.map(({ status }) => status.length));
  const repoWidth = Math.max(0, ...rows.map(({ repos }) => repos.length));

  return rows
    .map(({ key, repos, status, summary }) => {
      const cells = [key.padEnd(keyWidth), status.padEnd(statusWidth)];
      if (repoWidth > 0) cells.push(repos.padEnd(repoWidth));
      cells.push(collapseLineBreaks(summary));

      return cells.join('  ').trimEnd();
    })
    .join('\n');
}

// region | Helpers

/** Joins the lines of a summary with single spaces, so that each work item stays on one line. */
function collapseLineBreaks(text: string): string {
  return text.replaceAll(/\s*[\r\n]+\s*/g, ' ');
}

// endregion | Helpers
