import type { Writer } from '@williamthorsen/toolbelt.cli/candidate';
import type { OutputStyle } from '@williamthorsen/toolbelt.terminal/candidate';

import { readHome } from '../portable/paths.ts';
import type { PortableIndex } from '../portable-index/index-schema.ts';
import { openIndex } from '../portable-index/load-index.ts';
import { buildLineFormat, formatStatusLine } from './render-status-lines.ts';
import { PROG, type RepoContext, resolveRunOutputStyle, type VerbRun } from './verb-run.ts';

/**
 * Opens the index that the flags and the environment name, after printing the warnings that loading it raised, or
 * reports why it cannot be opened and returns the exit status.
 */
export function openPortableRun(
  context: RepoContext,
  flags: { config: string | undefined; index: string | undefined },
  stdout: Writer,
  stderr: Writer,
): OpenedRun | number {
  const run: PortableRun = {
    env: context.env,
    home: readHome(context.env),
    isStdoutTty: context.isStdoutTty,
    stderr: (line) => stderr.write(`${line}\n`),
    stdout: (line) => stdout.write(`${line}\n`),
  };
  const style = resolveRunOutputStyle(run);
  if (style === undefined) return 1;

  const opened = openIndex({
    configFlag: flags.config,
    cwd: context.cwd,
    env: context.env,
    fetcher: context.indexFetcher,
    home: run.home,
    indexFlag: flags.index,
  });
  if ('message' in opened) {
    run.stderr(`${PROG}: ${opened.message}`);
    return opened.status;
  }
  const format = buildLineFormat(style, run.home);
  for (const warning of opened.warnings) run.stderr(formatStatusLine(format, 'stderr', 'warning', warning).text);
  return { index: opened.index, run, style };
}

/** A run whose index is open, with the style in which it reports. */
export interface OpenedRun {
  index: PortableIndex;
  run: PortableRun;
  style: OutputStyle;
}

/**
 * The part of a command's run that `portable report`, `portable search`, and `portable show` use; they do not read the
 * registry.
 */
export type PortableRun = Pick<VerbRun, 'env' | 'home' | 'isStdoutTty' | 'stderr' | 'stdout'>;
