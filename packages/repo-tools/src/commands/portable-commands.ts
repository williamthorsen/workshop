import { createCli } from '@williamthorsen/toolbelt.cli/candidate';

import { INDEX_VARIABLE } from '../portable-index/index-location.ts';
import { RUNTIMES } from '../portable-index/index-schema.ts';
import { REPORT_SECTIONS, type ReportSection } from '../portable-index/report-index.ts';
import { runPortableReport } from './runPortableReport.ts';
import { runPortableSearch } from './runPortableSearch.ts';
import { runPortableShow } from './runPortableShow.ts';
import type { RepoContext } from './verb-run.ts';

const { defineCommand } = createCli<RepoContext>();

const PORTABLE_CONFIG_FLAG = {
  type: 'string',
  short: 'c',
  description: 'Config file whose portableIndex names the index (default: ~/.config/thor-repo/config.yaml)',
  valueHint: 'path',
} as const;

const PORTABLE_INDEX_FLAG = {
  type: 'string',
  description: `Index to read, as a local path or owner/name:ref:path, in place of ${INDEX_VARIABLE} and the config file`,
  valueHint: 'source',
} as const;

const PORTABLE_INDEX_HELP = `The index is a local file or a file on GitHub, written owner/name:ref:path, which is read through gh and cached under $XDG_CACHE_HOME/thor-repo or ~/.cache/thor-repo, revalidated by its ETag on each run; when the fetch fails, the cached copy is used with a warning. --index names it, else ${INDEX_VARIABLE}, else the portableIndex key of the config file, a source string or a mapping of repo, ref, and path.`;

/** The `portable report` command. */
export const PORTABLE_REPORT_COMMAND = defineCommand({
  summary: 'Report duplicated, undescribed, and non-portable code in the index',
  description: `Prints four lists, each grouped by repository: candidates that share a value export name with a candidate of another package or repository, candidates that share one with a published package, value exports without a doc description, and candidates that import code of their repository outside portable/. Names are compared lowercased and without - and _, and neither type exports nor default exports count as duplicates. A candidate is not reported against its own package, whose entry point re-exports it. --duplicates, --missing-descriptions, and --outside-imports each select their lists and combine; without any of them, the report prints all four. Exits 0 whatever the lists contain. ${PORTABLE_INDEX_HELP}`,
  examples: [
    { description: 'Print every list', command: '{invocation}' },
    { description: 'Print the duplicates alone', command: '{invocation} --duplicates' },
    {
      description: 'Print the exports without a description as JSON',
      command: '{invocation} --missing-descriptions --json',
    },
  ],
  flags: {
    config: PORTABLE_CONFIG_FLAG,
    duplicates: {
      type: 'boolean',
      description: 'Print the candidates that duplicate another candidate or a published package',
    },
    index: PORTABLE_INDEX_FLAG,
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    missingDescriptions: { type: 'boolean', description: 'Print the value exports without a doc description' },
    outsideImports: { type: 'boolean', description: 'Print the candidates that import code outside portable/' },
  },
  run: ({ context, flags, stderr, stdout }) =>
    runPortableReport(
      context,
      {
        config: flags.config,
        index: flags.index,
        isJson: flags.json,
        sections: selectSections(flags),
      },
      stdout,
      stderr,
    ),
});

/** The `portable search` command. */
export const PORTABLE_SEARCH_COMMAND = defineCommand({
  summary: 'Search the index for packages and portable code that match a query',
  description: `Ranks the index's entries lexically against the query words: names and export names first, then descriptions, then export descriptions, weighted by how rare each word is, with camel-case names split into words. Each result shows its runtime and where it is: name@version for a package, which is what to install, and repository:path@commit for a candidate, which is what to read. It lists the matching export names and the query words that it matched, and marks as weak a result that matches fewer than half of them. Exits 0 whether or not anything matched. ${PORTABLE_INDEX_HELP}`,
  operands: [{ name: 'query', description: 'The words to search for', variadic: true }],
  examples: [
    { description: 'Search for a helper', command: '{invocation} convert an unknown thrown value to an Error' },
    {
      description: 'Search the code that runs in a browser',
      command: '{invocation} download a text file --runtime browser',
    },
    {
      description: 'Search a local index as JSON',
      command: '{invocation} parse arguments --index portable-index.json --json',
    },
  ],
  flags: {
    config: PORTABLE_CONFIG_FLAG,
    index: PORTABLE_INDEX_FLAG,
    json: { type: 'boolean', description: 'Print the result as JSON on stdout' },
    kind: { type: 'string', description: 'Keep only the entries of this kind', choices: ['package', 'candidate'] },
    limit: {
      type: 'string',
      description: 'The most results to print',
      valueHint: 'n',
      default: 10,
      parse: parseLimit,
    },
    runtime: {
      type: 'string',
      description: 'Keep only the entries of this runtime and the universal ones',
      choices: RUNTIMES,
    },
  },
  run: ({ context, flags, operands, stderr, stdout }) =>
    runPortableSearch(
      context,
      operands.query.join(' '),
      {
        config: flags.config,
        index: flags.index,
        isJson: flags.json,
        kind: flags.kind,
        limit: flags.limit,
        runtime: flags.runtime,
      },
      stdout,
      stderr,
    ),
});

/** The `portable show` command. */
export const PORTABLE_SHOW_COMMAND = defineCommand({
  summary: 'Print one record of the index',
  description: `Prints the record of the entry with <name>, a package's name with its scope or a candidate's name. When several entries share the name, lists each one as repository:path, a form that <name> also accepts, and exits 1; an unknown name also exits 1. ${PORTABLE_INDEX_HELP}`,
  operands: [{ name: 'name', description: 'The name of an entry, or its repository:path' }],
  examples: [
    { description: 'Print a package', command: '{invocation} @williamthorsen/toolbelt.objects' },
    { description: 'Print a candidate by its source', command: '{invocation} owner/app:src/portable/toError.ts' },
  ],
  flags: {
    config: PORTABLE_CONFIG_FLAG,
    index: PORTABLE_INDEX_FLAG,
    json: { type: 'boolean', description: 'Print the record as JSON on stdout' },
  },
  run: ({ context, flags, operands, stderr, stdout }) =>
    runPortableShow(
      context,
      operands.name,
      { config: flags.config, index: flags.index, isJson: flags.json },
      stdout,
      stderr,
    ),
});

// region | Helpers

/** Parses `--limit` as a positive integer, throwing for any other value. */
function parseLimit(raw: string): number {
  const limit = Number(raw);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('must be a positive integer');
  return limit;
}

/** Returns the report sections whose flags are set. */
function selectSections(flags: Record<ReportSection, boolean>): Set<ReportSection> {
  return new Set(REPORT_SECTIONS.filter((section) => flags[section]));
}

// endregion | Helpers
