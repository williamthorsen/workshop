import { measureWidth } from '@williamthorsen/toolbelt.terminal/candidate';

import { expandTilde } from '../portable/paths.ts';
import { readEntryFields, type RegistryEntry, selectEntries } from '../registry/registry.ts';
import { findUnexpandablePath, readRunRegistry, reportFailure, type VerbRun } from './verb-run.ts';

export const CLONE_STATES = ['present', 'absent', 'all'] as const;

/** The selection and output form of a `list` run. */
export interface ListOptions {
  clone: (typeof CLONE_STATES)[number];
  isJson: boolean;
  runner: string | undefined;
  stack: string | undefined;
  tag: string | undefined;
  visibility: string | undefined;
}

/** Runs `list`: prints the selected entries as a table, or as JSON, each with its path as written. */
export function runList(run: VerbRun, options: ListOptions): number {
  const registry = readRunRegistry(run);
  if (typeof registry === 'string') return reportFailure(run, registry);
  const unexpandable = findUnexpandablePath(run, registry.entries);
  if (unexpandable !== undefined) return reportFailure(run, unexpandable);
  const matchedEntries = selectEntries(registry.entries, options);
  // The drift sweep reads a missing path as a repo without a clone here, so a pathless entry is refused instead.
  if (matchedEntries.some((entry) => entry.path === undefined)) {
    return reportFailure(run, `registry entry has no path: ${run.file}`);
  }
  const selectedEntries =
    options.clone === 'all'
      ? matchedEntries
      : matchedEntries.filter(
          (entry) =>
            run.adapters.isDirectory(expandTilde(entry.path ?? '', run.home)) === (options.clone === 'present'),
        );

  if (options.isJson) {
    run.stdout(JSON.stringify({ repos: selectedEntries.map((entry) => readEntryFields(entry)) }, null, 2));
    return 0;
  }
  if (selectedEntries.length === 0) return 0;
  for (const line of renderTable(selectedEntries)) run.stdout(line);
  return 0;
}

// region | Helpers

/** The columns of the table, each with its header and the cell that it reads from an entry. */
const COLUMNS: readonly { header: string; readCell: (entry: RegistryEntry) => string | undefined }[] = [
  { header: 'NAME', readCell: (entry) => entry.name },
  { header: 'PATH', readCell: (entry) => entry.path },
  { header: 'VISIBILITY', readCell: (entry) => entry.visibility },
  { header: 'RUNNER', readCell: (entry) => entry.runner },
  { header: 'STACK', readCell: (entry) => joinCells(entry.stack) },
  { header: 'TAGS', readCell: (entry) => joinCells(entry.tags) },
];

/** Joins a list for a table cell, or returns `undefined` for an empty one. */
function joinCells(values: readonly string[]): string | undefined {
  return values.length === 0 ? undefined : values.join(',');
}

/** Returns the header row and one row per entry, each column padded to its widest cell and each row trimmed. */
function renderTable(entries: readonly RegistryEntry[]): string[] {
  const rows = [
    COLUMNS.map((column) => column.header),
    ...entries.map((entry) => COLUMNS.map((column) => column.readCell(entry) ?? '-')),
  ];
  const widths = COLUMNS.map((_, index) => Math.max(...rows.map((row) => measureWidth(row[index] ?? ''))));
  return rows.map((row) =>
    row
      .map((cell, index) => cell + ' '.repeat((widths[index] ?? 0) - measureWidth(cell)))
      .join('  ')
      .trimEnd(),
  );
}

// endregion | Helpers
