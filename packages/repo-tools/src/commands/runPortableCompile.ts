import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import type { ReportLine } from '../move/settle-move.ts';
import type { ImportProblem } from '../portable-index/candidates.ts';
import { compileIndex, parsePortableIndex } from '../portable-index/compile-index.ts';
import { type CompileResult, deriveCompileStatus, type RepositoryOutcome } from '../portable-index/compile-result.ts';
import type { PortableIndex } from '../portable-index/index-schema.ts';
import { readRegistry } from '../registry/registry.ts';
import { buildLineFormat, formatStatusLine, type LineFormat } from './render-status-lines.ts';
import { formatEntryName, PROG, reportFailure, resolveRunOutputStyle, type VerbRun, writeReport } from './verb-run.ts';

/**
 * Runs `portable compile`: compiles the portable-code index of every registered repository on GitHub, reports what
 * differs from the index at `indexFile`, and writes the new index under `--write`.
 */
export async function runPortableCompile(
  run: VerbRun,
  indexFile: string,
  options: { isJson: boolean; isWrite: boolean },
): Promise<number> {
  const style = resolveRunOutputStyle(run);
  if (style === undefined) return 1;
  const registry = readRegistry({ file: run.file, isRequired: true });
  if (typeof registry === 'string') return reportFailure(run, registry);

  const indexPath = path.resolve(run.cwd, indexFile);
  const warnings: string[] = [];
  const previous = readPreviousIndex(indexPath, indexFile, warnings);
  const repositories = [...new Set(registry.entries.map((entry) => entry.repo).filter((repo) => repo !== undefined))];
  const unreadEntries = registry.entries
    .filter((entry) => entry.repo === undefined)
    .map((entry) => formatEntryName(entry));

  const { default: ts } = await import('typescript');
  const output = compileIndex({ now: run.now, previous, repositories, source: run.portableSource, ts });

  let isWritten = false;
  if (options.isWrite && output.isChanged) {
    const failure = writeIndex(indexPath, output.index);
    if (failure !== undefined) return reportFailure(run, `cannot write ${indexFile}: ${failure}`);
    isWritten = true;
  }
  const result: CompileResult = {
    index: indexFile,
    isChanged: output.isChanged,
    isWrite: options.isWrite,
    isWritten,
    problems: output.problems,
    repositories: output.outcomes,
    unreadEntries,
    warnings,
  };
  writeReport(run, renderCompileReport(buildLineFormat(style, run.home), result), result, options.isJson);
  return deriveCompileStatus(result);
}

/** Renders a compile's result as status lines: one per repository with something to report, then the outcome. */
export function renderCompileReport(format: LineFormat, result: CompileResult): ReportLine[] {
  const lines: ReportLine[] = Array.from(result.warnings, (warning) =>
    formatStatusLine(format, 'stderr', 'warning', warning),
  );
  if (result.unreadEntries.length > 0) {
    lines.push(
      formatStatusLine(format, 'stderr', 'warning', `no repo, so not read, for: ${result.unreadEntries.join(', ')}`),
    );
  }
  let unchanged = 0;
  for (const outcome of result.repositories) {
    if (outcome.status === 'unchanged') unchanged += 1;
    else if (outcome.status === 'failed') {
      lines.push(
        formatStatusLine(
          format,
          'stderr',
          'failed',
          `${outcome.repository}: cannot read: ${outcome.reason ?? 'unknown'}; its entries are kept`,
        ),
      );
    } else {
      lines.push(formatStatusLine(format, 'stdout', result.isWrite ? 'changed' : 'info', formatOutcome(outcome)));
    }
  }
  for (const problem of result.problems)
    lines.push(formatStatusLine(format, 'stderr', 'warning', formatProblem(problem)));
  if (unchanged > 0) {
    const noun = unchanged === 1 ? 'repository' : 'repositories';
    lines.push(formatStatusLine(format, 'stdout', 'passed', `${unchanged} ${noun} unchanged`));
  }
  lines.push(renderOutcomeLine(format, result));
  return lines;
}

// region | Helpers

/** Formats a short commit, or `none` for a repository without one. */
function formatCommit(commit: string | undefined): string {
  return commit === undefined ? 'none' : commit.slice(0, 7);
}

/** Formats a repository's change as `owner/name: abc1234 → def5678: +2 −1 ~3 entries`. */
function formatOutcome(outcome: RepositoryOutcome): string {
  const counts = `+${outcome.added.length} −${outcome.removed.length} ~${outcome.changed.length} entries`;
  return `${outcome.repository}: ${formatCommit(outcome.previousCommit)} → ${formatCommit(outcome.commit)}: ${counts}`;
}

/** Formats an import problem as a sentence naming the unit and the package. */
function formatProblem(problem: ImportProblem): string {
  const reason =
    problem.kind === 'dev-dependency'
      ? 'which its package declares only as a development dependency'
      : 'which its package does not declare';
  return `${problem.repository}: ${problem.path} imports ${problem.package}, ${reason}`;
}

/**
 * Reads the existing index, returning `undefined` when it is absent, and also when it cannot be used, which it adds to
 * `warnings`.
 */
function readPreviousIndex(indexPath: string, indexFile: string, warnings: string[]): PortableIndex | undefined {
  let text: string;
  try {
    text = fs.readFileSync(indexPath, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    warnings.push(`cannot read ${indexFile}: ${describeError(error)}; compiling every repository`);
    return undefined;
  }
  const parsed = parsePortableIndex(text);
  if (typeof parsed === 'string') {
    warnings.push(`${indexFile} ${parsed}; compiling every repository`);
    return undefined;
  }
  return parsed;
}

/** Renders the closing line: what was written, what `--write` would write, or that the index is current. */
function renderOutcomeLine(format: LineFormat, result: CompileResult): ReportLine {
  if (!result.isChanged)
    return formatStatusLine(format, 'stdout', 'passed', `${result.index} is current; nothing to write`);
  if (result.isWritten) return formatStatusLine(format, 'stdout', 'changed', `wrote ${result.index}`);
  return formatStatusLine(
    format,
    'stdout',
    'info',
    `${result.index} differs; run ${PROG} portable compile ${result.index} --write to write it`,
  );
}

/** Writes the index beside its file and renames it into place, returning the reason for a failure. */
function writeIndex(indexPath: string, index: PortableIndex): string | undefined {
  const temporary = `${indexPath}.${crypto.randomBytes(3).toString('hex')}`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(index, null, 2)}\n`, { flag: 'wx' });
    fs.renameSync(temporary, indexPath);
    return undefined;
  } catch (error) {
    fs.rmSync(temporary, { force: true });
    return describeError(error);
  }
}

// endregion | Helpers
