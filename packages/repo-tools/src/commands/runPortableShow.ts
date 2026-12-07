import type { Writer } from '@williamthorsen/toolbelt.cli/candidate';

import type { ReportLine } from '../move/settle-move.ts';
import type { IndexEntry } from '../portable-index/index-schema.ts';
import type { ShowResult } from '../portable-index/search-result.ts';
import { openPortableRun } from './portable-run.ts';
import { PROG, type RepoContext, writeReport } from './verb-run.ts';

/**
 * Runs `portable show`: prints the record that a name selects, matched exactly and then as `repository:path`, or
 * reports an unknown name, or an ambiguous one with the `repository:path` of each entry that it names.
 */
export function runPortableShow(
  context: RepoContext,
  name: string,
  options: { config: string | undefined; index: string | undefined; isJson: boolean },
  stdout: Writer,
  stderr: Writer,
): number {
  const opened = openPortableRun(context, options, stdout, stderr);
  if (typeof opened === 'number') return opened;
  const { index, run } = opened;

  const matches = findEntries(index.entries, name);
  const [entry] = matches;
  if (entry === undefined) {
    run.stderr(`${PROG}: no entry is named ${name}`);
    return 1;
  }
  if (matches.length > 1) {
    run.stderr(`${PROG}: ${name} names ${matches.length} entries; name one as repository:path:`);
    for (const match of matches) run.stderr(`  ${formatSourceId(match)} (${match.kind})`);
    return 1;
  }
  const result: ShowResult = { entry };
  writeReport(run, renderShowReport(entry), result, options.isJson);
  return 0;
}

/** Renders a record as labelled lines, with one line per export. */
export function renderShowReport(entry: IndexEntry): ReportLine[] {
  const fields: Array<[string, string]> = [
    ['name', entry.name],
    ['kind', entry.kind],
    ...(entry.kind === 'package' ? [['version', entry.version] satisfies [string, string]] : []),
    ['runtime', entry.runtime],
    ['source', `${formatSourceId(entry)}@${entry.source.commit} (${entry.source.visibility})`],
    ...(entry.description === undefined ? [] : [['description', entry.description] satisfies [string, string]]),
    ['dependencies', formatList(entry.dependencies)],
    ['peerDependencies', formatList(entry.peerDependencies)],
  ];
  if (entry.kind === 'package') {
    fields.push(['bin', formatList(entry.bin)]);
  } else {
    fields.push(
      ['requires', formatList(entry.requires)],
      ['directive', entry.constraints.directive ?? 'none'],
      ['styling', entry.constraints.styling ?? 'none'],
      [
        'repoImports',
        formatList(entry.constraints.repoImports.map((item) => `${item.specifier}${item.isTypeOnly ? ' (type)' : ''}`)),
      ],
      ['lines', String(entry.lines)],
      ['tests', String(entry.tests)],
    );
  }

  const width = Math.max(...fields.map(([label]) => label.length)) + 2;
  const lines: ReportLine[] = fields.map(([label, value]) => ({
    stream: 'stdout',
    text: `${`${label}:`.padEnd(width)}${value}`,
  }));
  lines.push({ stream: 'stdout', text: `exports:${entry.exports.length === 0 ? ' none' : ''}` });
  for (const fact of entry.exports) {
    lines.push({ stream: 'stdout', text: `  ${fact.kind} ${fact.signature ?? fact.name}` });
    if (fact.description !== undefined) lines.push({ stream: 'stdout', text: `      ${fact.description}` });
  }
  return lines;
}

// region | Helpers

/** Returns the entries whose name is `name`, else, for a name with a colon, those whose source is `repository:path`. */
function findEntries(entries: readonly IndexEntry[], name: string): IndexEntry[] {
  const named = entries.filter((entry) => entry.name === name);
  if (named.length > 0 || !name.includes(':')) return named;
  return entries.filter((entry) => formatSourceId(entry) === name);
}

/** Formats a list for a labelled line, or `none` when it is empty. */
function formatList(items: readonly string[]): string {
  return items.length === 0 ? 'none' : items.join(', ');
}

/** Formats the `repository:path` that identifies an entry's source. */
function formatSourceId(entry: IndexEntry): string {
  return `${entry.source.repository}:${entry.source.path}`;
}

// endregion | Helpers
