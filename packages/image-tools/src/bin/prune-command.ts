import { type Dirent, lstatSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

import { serializeReadout } from '@williamthorsen/readout';
import { CliError, type Command, createCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { parseDuration } from '../jobs/parse-flag-values.ts';
import { CACHE_SUBDIR, resolveDefaultOutputDir } from '../output/resolve-default-output-dir.ts';
import { planPrune, type RunEntry, type RunPlan, type RunSnapshot } from '../prune/plan-prune.ts';
import { describeFileError } from './describe-file-error.ts';
import { formatImageCount } from './format-image-count.ts';
import { RECORD_FILE } from './generate-command.ts';
import { KEPT_FILE } from './keep-command.ts';
import type { RunEffects } from './run.ts';

/** The age past which a run's images are pruned when `--older-than` is not given. */
export const DEFAULT_OLDER_THAN = '7d';

const { defineCommand } = createCli<RunEffects>();

/** Defines the `prune` command. */
export function definePruneCommand(): Command<RunEffects> {
  return defineCommand({
    summary: 'Delete the images that were not kept from old runs',
    description: `Scan the run directories directly under the output directory and, in each run older than --older-than, delete the images that ${RECORD_FILE} lists and ${KEPT_FILE} does not. A run's age comes from the createdAt of its ${RECORD_FILE}. Prune keeps ${RECORD_FILE}, ${KEPT_FILE}, and review.html as a log of what was tried, and never deletes a file that ${RECORD_FILE} does not list. --whole-runs deletes each old run that has no kept image and contains only files that thor-image writes. A run whose ${RECORD_FILE} or ${KEPT_FILE} is invalid is skipped and reported, and prune exits 1. Print one line per run that prune changes, then the total. Prune needs neither Apple Silicon nor uv.`,
    flags: {
      dryRun: {
        type: 'boolean',
        short: 'n',
        description: 'Print what prune would delete, and delete nothing',
      },
      json: { type: 'boolean', description: 'Print what prune deleted, or would delete, as JSON on stdout' },
      olderThan: {
        type: 'string',
        description: `Prune runs older than this duration, a whole number and s, m, h, or d. Default: ${DEFAULT_OLDER_THAN}`,
        valueHint: 'duration',
        parse: readOlderThan,
      },
      outputDir: {
        type: 'path',
        short: 'o',
        description: `The directory that holds the runs. Default: $XDG_CACHE_HOME/${CACHE_SUBDIR}/<project>, or ~/.cache/${CACHE_SUBDIR}/<project>, as for generate`,
        valueHint: 'dir',
      },
      wholeRuns: {
        type: 'boolean',
        description: `Delete each old run directory, ${RECORD_FILE} included, that has no kept image and contains only files that thor-image writes`,
      },
    },
    examples: [
      { description: 'List what pruning would delete', command: '{invocation} --dry-run' },
      {
        description: 'Delete the runs older than a day that have no kept image, and the unkept images of the rest',
        command: '{invocation} --older-than 1d --whole-runs',
      },
    ],
    run: ({ context, flags, stderr, stdout }) =>
      runPrune(
        context,
        {
          isDryRun: flags.dryRun,
          isJson: flags.json,
          isWholeRuns: flags.wholeRuns,
          olderThan: flags.olderThan ?? readOlderThan(DEFAULT_OLDER_THAN),
          outputDir: flags.outputDir,
        },
        { stderr, stdout },
      ),
  });
}

// region | Helpers

/** A threshold age, in milliseconds and as the invocation wrote it. */
interface OlderThan {
  readonly milliseconds: number;
  readonly text: string;
}

/** The result of a prune, which the text and the JSON renderers both read. */
interface PruneResult {
  readonly bytes: number;
  readonly dryRun: boolean;
  readonly olderThan: string;
  readonly outputDir: string;
  readonly runs: readonly PrunedRun[];
  readonly skipped: readonly { readonly problems: readonly string[]; readonly runDir: string }[];
}

/** One run that prune changed, or would change. */
interface PrunedRun {
  readonly bytes: number;
  /** The absolute paths deleted: the images, or for a whole run its directory alone. */
  readonly deleted: readonly string[];
  /** Why `--whole-runs` kept the run, which is absent when it did not apply. */
  readonly reason?: 'foreign-files' | 'has-kept';
  readonly runDir: string;
  readonly wholeRun: boolean;
}

/** Applies each plan that deletes something, unless the prune is dry, and states what was deleted. */
function applyPlans(plans: readonly RunPlan[], isDryRun: boolean): PrunedRun[] {
  const pruned = plans.flatMap((plan) => describePrunedRun(plan));
  if (isDryRun) return pruned;
  for (const [index, run] of pruned.entries()) {
    try {
      for (const target of run.deleted) rmSync(target, { recursive: run.wholeRun });
    } catch (error) {
      throw new CliError(
        `cannot delete from ${run.runDir}: ${describeFileError(error)}; ${formatRunCount(index)} pruned before it ${index === 1 ? 'stays' : 'stay'} pruned`,
      );
    }
  }
  return pruned;
}

/** Orders directory entries by name, so that runs named by their timestamps are reported oldest first. */
function compareNames(left: Dirent, right: Dirent): number {
  return left.name < right.name ? -1 : left.name > right.name ? 1 : 0;
}

/** States what a plan deletes, or nothing for a plan that deletes nothing. */
function describePrunedRun(plan: RunPlan): PrunedRun[] {
  if (plan.kind === 'whole-run') {
    return [{ bytes: plan.bytes, deleted: [plan.runDir], runDir: plan.runDir, wholeRun: true }];
  }
  if (plan.kind !== 'images' || plan.files.length === 0) return [];
  const deleted = plan.files.map((file) => path.join(plan.runDir, file));
  const reason = plan.reason === undefined ? {} : { reason: plan.reason };
  return [{ bytes: plan.bytes, deleted, ...reason, runDir: plan.runDir, wholeRun: false }];
}

/** Formats a size in decimal megabytes to one decimal place. */
function formatMegabytes(bytes: number): string {
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

/** Counts runs in words: `1 run`, `2 runs`. */
function formatRunCount(count: number): string {
  return `${count} ${count === 1 ? 'run' : 'runs'}`;
}

/** Renders the result for a person: one line per run that prune changed, then the total. */
function formatText(result: PruneResult): string {
  const verb = result.dryRun ? 'would delete' : 'deleted';
  const lines = result.runs.map((run) => {
    if (run.wholeRun) return `${run.runDir}: ${verb} the run (${formatMegabytes(run.bytes)})`;
    const images = `${run.runDir}: ${verb} ${formatImageCount(run.deleted.length)} (${formatMegabytes(run.bytes)})`;
    if (run.reason === 'has-kept') return `${images}; kept the run, which has a kept image`;
    if (run.reason === 'foreign-files')
      return `${images}; kept the run, which contains files that thor-image did not write`;
    return images;
  });
  const wholeRuns = result.runs.filter((run) => run.wholeRun).length;
  const images = result.runs.filter((run) => !run.wholeRun).reduce((total, run) => total + run.deleted.length, 0);
  const parts = [
    ...(images > 0 ? [formatImageCount(images)] : []),
    ...(wholeRuns > 0 ? [formatRunCount(wholeRuns)] : []),
  ];
  const total =
    parts.length === 0
      ? `thor-image prune: found nothing to delete in runs older than ${result.olderThan}`
      : `thor-image prune: ${verb} ${parts.join(' and ')} (${formatMegabytes(result.bytes)}) from runs older than ${result.olderThan}`;
  return `${[...lines, total].join('\n')}\n`;
}

/** Lists a run directory's entries without following symlinks. */
function listEntries(runDir: string): RunEntry[] {
  return readdirSync(runDir, { withFileTypes: true }).map((entry) => ({
    isFile: entry.isFile(),
    name: entry.name,
    size: entry.isFile() ? lstatSync(path.join(runDir, entry.name)).size : 0,
  }));
}

/** Parses an `--older-than` value, keeping its text for the report. */
function readOlderThan(raw: string): OlderThan {
  return { milliseconds: parseDuration(raw), text: raw };
}

/** Reads a file that may not exist, returning `undefined` for an absent one. */
function readOptionalFile(filePath: string): string | undefined {
  try {
    return readFileSync(filePath, 'utf8');
  } catch (error) {
    if (describeFileError(error) === 'ENOENT') return undefined;
    throw new CliError(`cannot read ${filePath}: ${describeFileError(error)}`);
  }
}

/** Reads the subdirectories of `outputDir` that contain a run record, or none when the directory does not exist. */
function readRuns(outputDir: string): RunSnapshot[] {
  let entries: Dirent[];
  try {
    entries = readdirSync(outputDir, { withFileTypes: true });
  } catch (error) {
    if (describeFileError(error) === 'ENOENT') return [];
    throw new CliError(`cannot read ${outputDir}: ${describeFileError(error)}`);
  }
  const runs: RunSnapshot[] = [];
  const directories = entries.filter((candidate) => candidate.isDirectory()).toSorted(compareNames);
  for (const entry of directories) {
    const runDir = path.join(outputDir, entry.name);
    const recordText = readOptionalFile(path.join(runDir, RECORD_FILE));
    if (recordText === undefined) continue;
    runs.push({
      entries: listEntries(runDir),
      keptText: readOptionalFile(path.join(runDir, KEPT_FILE)),
      recordText,
      runDir,
    });
  }
  return runs;
}

/** Runs `prune`: plans each run, deletes unless the prune is dry, and reports the result and every skipped run. */
function runPrune(
  effects: RunEffects,
  options: {
    isDryRun: boolean;
    isJson: boolean;
    isWholeRuns: boolean;
    olderThan: OlderThan;
    outputDir: string | undefined;
  },
  streams: { stderr: Writer; stdout: Writer },
): number {
  const outputDir =
    options.outputDir ??
    resolveDefaultOutputDir({ env: effects.env, homeDir: effects.homeDir, projectName: effects.readProjectName() });
  const plans = planPrune({
    isWholeRuns: options.isWholeRuns,
    now: effects.now(),
    runs: readRuns(outputDir),
    thresholdMs: options.olderThan.milliseconds,
  });
  const runs = applyPlans(plans, options.isDryRun);
  const skipped = plans
    .filter((plan) => plan.kind === 'skipped')
    .map((plan) => ({ problems: plan.problems, runDir: plan.runDir }));
  const result: PruneResult = {
    bytes: runs.reduce((total, run) => total + run.bytes, 0),
    dryRun: options.isDryRun,
    olderThan: options.olderThan.text,
    outputDir,
    runs,
    skipped,
  };

  for (const run of skipped) {
    for (const problem of run.problems) streams.stderr.write(`thor-image prune: skipped ${run.runDir}: ${problem}\n`);
  }
  streams.stdout.write(
    options.isJson
      ? `${serializeReadout({
          data: result,
          sensitive: [],
        })}\n`
      : formatText(result),
  );
  return skipped.length > 0 ? 1 : 0;
}

// endregion | Helpers
