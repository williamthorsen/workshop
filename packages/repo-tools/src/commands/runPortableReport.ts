import type { Writer } from '@williamthorsen/toolbelt.cli/candidate';

import type { ReportLine } from '../move/settle-move.ts';
import { REPORT_SECTIONS, reportIndex, type ReportSection } from '../portable-index/report-index.ts';
import type { ReportResult } from '../portable-index/report-result.ts';
import { openPortableRun } from './portable-run.ts';
import { type RepoContext, writeReport } from './verb-run.ts';

/** Runs `portable report`: prints the selected lists, or all of them when the options select none. */
export function runPortableReport(
  context: RepoContext,
  options: ReportCommandOptions,
  stdout: Writer,
  stderr: Writer,
): number {
  const opened = openPortableRun(context, options, stdout, stderr);
  if (typeof opened === 'number') return opened;
  const { index, run } = opened;

  const selected = REPORT_SECTIONS.filter((section) => options.sections.has(section));
  const result = reportIndex(index.entries, new Set(selected.length === 0 ? REPORT_SECTIONS : selected));
  writeReport(run, renderReport(result), result, options.isJson);
  return 0;
}

/** Renders a report: a heading per list, then its items under the repository that each one concerns. */
export function renderReport(result: ReportResult): ReportLine[] {
  const sections: Array<{ heading: string; items: RepositoryItem[] | undefined }> = [
    {
      heading: 'Duplicates between candidates',
      items: result.duplicates?.flatMap((group) =>
        group.candidates.map((ref) => ({
          repository: ref.repository,
          text: `${ref.exportName}  ${ref.location}  also in: ${listOthers(group.candidates, ref.location)}`,
        })),
      ),
    },
    {
      heading: 'Candidates that duplicate a package',
      items: result.packageDuplicates?.map((item) => ({
        repository: item.candidate.repository,
        text: `${item.candidate.exportName}  ${item.candidate.location}  provided by: ${item.packages.map((ref) => ref.location).join(', ')}`,
      })),
    },
    {
      heading: 'Value exports without a description',
      items: result.missingDescriptions?.map((item) => ({
        repository: item.entry.repository,
        text: `${item.entry.location}  ${item.exports.join(', ')}`,
      })),
    },
    {
      heading: 'Candidates that import code outside portable/',
      items: result.outsideImports?.map((item) => ({
        repository: item.candidate.repository,
        text: `${item.candidate.location}  ${item.imports.map((entry) => `${entry.specifier}${entry.isTypeOnly ? ' (type)' : ''}`).join(', ')}`,
      })),
    },
  ];

  const lines: ReportLine[] = [];
  for (const { heading, items } of sections) {
    if (items === undefined) continue;
    const separator: ReportLine[] = lines.length > 0 ? [{ stream: 'stdout', text: '' }] : [];
    lines.push(...separator, { stream: 'stdout', text: heading }, ...renderItems(items));
  }
  return lines;
}

/** The flags that select the lists and name the index, and the output mode. */
export interface ReportCommandOptions {
  config: string | undefined;
  index: string | undefined;
  isJson: boolean;
  sections: ReadonlySet<ReportSection>;
}

// region | Helpers

/** One line of a list, with the repository under which it prints. */
interface RepositoryItem {
  repository: string;
  text: string;
}

/** Lists the locations of a group's candidates other than the one at `location`. */
function listOthers(candidates: ReadonlyArray<{ location: string }>, location: string): string {
  return candidates
    .filter((ref) => ref.location !== location)
    .map((ref) => ref.location)
    .join(', ');
}

/** Renders a list's items under a line per repository, or a line saying that the list is empty. */
function renderItems(items: readonly RepositoryItem[]): ReportLine[] {
  if (items.length === 0) return [{ stream: 'stdout', text: '  none found' }];
  const lines: ReportLine[] = [];
  let repository: string | undefined;
  const sorted = items.toSorted((a, b) => a.repository.localeCompare(b.repository));
  for (const item of sorted) {
    if (item.repository !== repository) {
      repository = item.repository;
      lines.push({ stream: 'stdout', text: `  ${repository}` });
    }
    lines.push({ stream: 'stdout', text: `    ${item.text}` });
  }
  return lines;
}

// endregion | Helpers
