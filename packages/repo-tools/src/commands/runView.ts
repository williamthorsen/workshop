import { expandTilde } from '../portable/paths.ts';
import { readEntryFields, type RegistryEntry } from '../registry/registry.ts';
import { findUnexpandablePath, readRunRegistry, reportFailure, type VerbRun } from './verb-run.ts';

/** The output form of a `view` run. */
export interface ViewOptions {
  isJson: boolean;
}

/** Runs `view`: prints the merged entry named `name` as labelled lines, or its fields as written as JSON. */
export function runView(run: VerbRun, name: string, options: ViewOptions): number {
  const registry = readRunRegistry(run);
  if (typeof registry === 'string') return reportFailure(run, registry);
  const matches = registry.entries.filter((entry) => entry.name === name);
  const [entry] = matches;
  if (entry === undefined) return reportFailure(run, `the registry does not contain an entry named ${name}`);
  if (matches.length > 1) return reportFailure(run, `the registry contains ${matches.length} entries named ${name}`);

  if (options.isJson) {
    run.stdout(JSON.stringify(readEntryFields(entry), null, 2));
    return 0;
  }
  const unexpandable = findUnexpandablePath(run, [entry]);
  if (unexpandable !== undefined) return reportFailure(run, unexpandable);
  for (const line of renderEntryLines(entry, run.home)) run.stdout(line);
  return 0;
}

// region | Helpers

/** Joins a list for a labelled line, or returns `undefined` for an empty one, which the entry does not declare. */
function joinList(values: readonly string[]): string | undefined {
  return values.length === 0 ? undefined : values.join(', ');
}

/** Returns one `label: value` line per field that the entry declares, with its paths expanded against `home`. */
function renderEntryLines(entry: RegistryEntry, home: string): string[] {
  const fields: [string, string | undefined][] = [
    ['name', entry.name],
    ['path', entry.path === undefined ? undefined : expandTilde(entry.path, home)],
    ['repo', entry.repo],
    ['prefix', entry.prefix],
    ['visibility', entry.visibility],
    ['runner', entry.runner],
    ['stack', joinList(entry.stack)],
    ['tags', joinList(entry.tags)],
    ['formerPaths', joinList(entry.formerPaths.map((path) => expandTilde(path, home)))],
  ];
  const declared = fields.filter((field): field is [string, string] => field[1] !== undefined);
  const width = Math.max(...declared.map(([label]) => label.length)) + 2;
  return declared.map(([label, value]) => `${`${label}:`.padEnd(width)}${value}`);
}

// endregion | Helpers
