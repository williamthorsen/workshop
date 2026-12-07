import type { Writer } from '@williamthorsen/toolbelt.cli/candidate';
import type { OutputStyle } from '@williamthorsen/toolbelt.terminal/candidate';

import type { ReportLine } from '../move/settle-move.ts';
import type { IndexEntry, Runtime } from '../portable-index/index-schema.ts';
import { type SearchHit, searchIndex } from '../portable-index/search-index.ts';
import type { SearchResult, SearchResultItem } from '../portable-index/search-result.ts';
import { openPortableRun } from './portable-run.ts';
import { PROG, type RepoContext, writeReport } from './verb-run.ts';

/** Runs `portable search`: ranks the index's entries against the query and reports the best ones. */
export function runPortableSearch(
  context: RepoContext,
  query: string,
  options: SearchCommandOptions,
  stdout: Writer,
  stderr: Writer,
): number {
  const opened = openPortableRun(context, options, stdout, stderr);
  if (typeof opened === 'number') return opened;
  const { index, run, style } = opened;

  const outcome = searchIndex(index.entries, query, options);
  if (typeof outcome === 'string') {
    run.stderr(`${PROG}: ${outcome}`);
    return 2;
  }
  const result: SearchResult = {
    hasStrongMatch: outcome.hasStrongMatch,
    query,
    results: outcome.hits.map((hit) => buildResultItem(hit)),
    words: outcome.words,
  };
  writeReport(run, renderSearchReport(style, result), result, options.isJson);
  return 0;
}

/** Renders a search's result: a line per result followed by its details, then a note when no result is strong. */
export function renderSearchReport(style: OutputStyle, result: SearchResult): ReportLine[] {
  if (result.results.length === 0) return [{ stream: 'stdout', text: `no entry matched "${result.query}"` }];

  const lines: ReportLine[] = [];
  for (const item of result.results) {
    const marker = KIND_MARKERS[style === 'rich' ? 'rich' : 'plain'][item.kind];
    const weak = item.isWeak ? '  (weak)' : '';
    lines.push({
      stream: 'stdout',
      text: `${item.score.toFixed(2).padStart(6)}  ${marker} ${item.name}  [${item.runtime}]  ${item.location}${weak}`,
    });
    if (item.description !== undefined) lines.push(formatDetail(item.description));
    if (item.matchedExports.length > 0) lines.push(formatDetail(`exports: ${formatExports(item.matchedExports)}`));
    lines.push(
      formatDetail(`matched: ${item.matchedWords.join(', ')} (${item.matchedWords.length} of ${result.words.length})`),
    );
  }
  if (!result.hasStrongMatch) {
    lines.push({ stream: 'stdout', text: 'no entry matched at least half of the query words' });
  }
  return lines;
}

/** The filters, the cap, and the output mode of a search, with the flags that name the index. */
export interface SearchCommandOptions {
  config: string | undefined;
  index: string | undefined;
  isJson: boolean;
  kind: IndexEntry['kind'] | undefined;
  limit: number;
  runtime: Runtime | undefined;
}

// region | Helpers

/** The marker of each kind of entry: emoji in the rich style, a word otherwise. */
const KIND_MARKERS = {
  plain: { candidate: 'candidate', package: 'package  ' },
  rich: { candidate: '🧩', package: '📦' },
} as const;

/** The most matched exports that a text result lists. */
const MAX_LISTED_EXPORTS = 3;

/** Builds the JSON form of a hit, without the fields that its entry lacks. */
function buildResultItem(hit: SearchHit): SearchResultItem {
  const { entry } = hit;
  return {
    ...(entry.description !== undefined && { description: entry.description }),
    isWeak: hit.isWeak,
    kind: entry.kind,
    location: hit.location,
    matchedExports: hit.matchedExports,
    matchedWords: hit.matchedWords,
    name: entry.name,
    runtime: entry.runtime,
    score: Math.round(hit.score * 100) / 100,
    ...(entry.kind === 'package' && { version: entry.version }),
  };
}

/** Formats a result's detail line, indented under its name. */
function formatDetail(text: string): ReportLine {
  return { stream: 'stdout', text: `        ${text}` };
}

/** Lists the first matched exports, and how many more there are. */
function formatExports(names: readonly string[]): string {
  const listed = names.slice(0, MAX_LISTED_EXPORTS).join(', ');
  return names.length > MAX_LISTED_EXPORTS ? `${listed}, +${names.length - MAX_LISTED_EXPORTS} more` : listed;
}

// endregion | Helpers
