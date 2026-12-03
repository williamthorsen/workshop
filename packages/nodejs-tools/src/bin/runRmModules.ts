import fs from 'node:fs';
import path from 'node:path';

import type { Writer } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { safeParseInteger } from '@williamthorsen/toolbelt.numbers';

import { findLastActivity } from './findLastActivity.ts';
import { findProtectingPattern } from './findProtectingPattern.ts';
import type { TrackedFilesResult } from './findTrackedFiles.ts';
import { listNodeModulesDirs } from './listNodeModulesDirs.ts';
import { measureDiskUsage } from './measureDiskUsage.ts';
import { readProtectList } from './readProtectList.ts';
import { renderRmListing, renderRmSummary } from './rm-modules-text.ts';
import { EXIT_FAILED, EXIT_NOT_APPLICABLE, EXIT_OK, serializeResult } from './thor-node-result.ts';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The lockfiles that `--with-lockfile` deletes from the searched directory itself. */
export const LOCKFILES = [
  'pnpm-lock.yaml',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
] as const;

/**
 * Parses `--active-days`, which takes a positive whole number of days.
 *
 * @internal
 */
export function parseActiveDays(raw: string): number {
  const days = safeParseInteger(raw);
  if (days === undefined || days < 1) throw new Error('must be a positive whole number of days');

  return days;
}

/**
 * A `node_modules` directory that the search found, with whether it is kept and why. A kept directory is not
 * measured, so its `bytes` is null.
 */
export type RmDirectory =
  | {
      readonly bytes: number;
      readonly lastActivityAt: null;
      readonly message: null;
      readonly path: string;
      readonly pattern: null;
      readonly status: 'candidate' | 'deleted';
    }
  | {
      readonly bytes: number;
      readonly lastActivityAt: null;
      /** Why the deletion failed. */
      readonly message: string;
      readonly path: string;
      readonly pattern: null;
      readonly status: 'failed';
    }
  | {
      readonly bytes: null;
      /** When the project was last active, as ISO 8601. */
      readonly lastActivityAt: string;
      readonly message: null;
      readonly path: string;
      readonly pattern: null;
      readonly status: 'active';
    }
  | {
      readonly bytes: null;
      readonly lastActivityAt: null;
      readonly message: null;
      readonly path: string;
      /** The protect-list pattern that keeps the directory. */
      readonly pattern: string;
      readonly status: 'protected';
    }
  | {
      readonly bytes: null;
      readonly lastActivityAt: null;
      readonly message: null;
      readonly path: string;
      readonly pattern: null;
      readonly status: 'tracked' | 'unreadable';
    };

/** A lockfile in the searched directory that `--with-lockfile` deletes, with the outcome. */
export type RmLockfile =
  | { readonly message: null; readonly path: string; readonly status: 'candidate' | 'deleted' }
  | {
      /** Why the deletion failed. */
      readonly message: string;
      readonly path: string;
      readonly status: 'failed';
    };

/** The effects that `rm-modules` needs beyond the filesystem. */
export interface RmModulesEffects {
  /** Reports whether git tracks any file under a directory. */
  readonly findTrackedFiles: (dir: string) => TrackedFilesResult;
  readonly homeDir: string;
  /** Returns the current time in milliseconds since the epoch. */
  readonly now: () => number;
}

/** The parsed `rm-modules` options, with `path` absolute. */
export interface RmModulesOptions {
  readonly activeDays: number | undefined;
  readonly dryRun: boolean;
  readonly json: boolean;
  readonly path: string;
  readonly protectList: string | undefined;
  readonly withLockfile: boolean;
}

/** What `rm-modules` found and did, or why it does not apply. */
export type RmModulesResult =
  | ScannedRm
  | {
      readonly activeDays: number | null;
      readonly directories: readonly [];
      readonly lockfiles: null;
      readonly outcome: 'not-applicable';
      readonly path: string;
      readonly protectList: null;
      readonly reason: string;
      readonly warnings: readonly [];
    };

/** An entry that the search could not read. */
export interface RmWarning {
  readonly message: string;
  readonly path: string;
}

/**
 * Runs `rm-modules`: deletes every `node_modules` directory under the path that is not tracked by git, protected, or
 * recently active, and under `withLockfile` the path's own lockfiles, or under `dryRun` only reports them; writes the
 * text or under `json` the JSON document. Resolves to the exit code; a usage problem is thrown as a `UsageError`.
 *
 * @internal
 */
export function runRmModules(
  options: RmModulesOptions,
  effects: RmModulesEffects,
  streams: { readonly stderr: Writer; readonly stdout: Writer },
): number {
  const { stderr, stdout } = streams;

  const now = effects.now();
  const plan = planRmModules(options, effects, now);
  for (const warning of plan.warnings) stderr.write(`warning: cannot read ${warning.path}: ${warning.message}\n`);

  const result = plan.outcome === 'not-applicable' || options.dryRun ? plan : applyRmPlan(plan);
  if (result.outcome !== 'not-applicable' && !options.json) stdout.write(renderRmListing(result, now));

  const summary = renderRmSummary(result);
  const stdoutText = options.json ? serializeResult(result) : summary.stdout;
  if (stdoutText !== '') stdout.write(stdoutText);
  if (summary.stderr !== '') stderr.write(summary.stderr);

  return resolveRmModulesExitCode(result);
}

/** What `rm-modules` found under a path that exists, and what it did with it. */
export interface ScannedRm {
  /** The active window in days, or null without `--active-days`. */
  readonly activeDays: number | null;
  readonly directories: readonly RmDirectory[];
  /** The lockfiles present in the path, or null without `--with-lockfile`. */
  readonly lockfiles: readonly RmLockfile[] | null;
  readonly outcome: 'applied' | 'planned';
  readonly path: string;
  /** The protect-list file, or null without `--protect-list`. */
  readonly protectList: string | null;
  readonly reason: null;
  readonly warnings: readonly RmWarning[];
}

// region | Helpers

/** Deletes the planned candidates, recording each one as deleted or failed with the reason that it failed. */
function applyRmPlan(plan: ScannedRm): ScannedRm {
  const directories = plan.directories.map((directory): RmDirectory => {
    if (directory.status !== 'candidate') return directory;

    const message = removeEntry(directory.path);
    return message === undefined ? { ...directory, status: 'deleted' } : { ...directory, message, status: 'failed' };
  });
  const lockfiles = plan.lockfiles?.map((lockfile): RmLockfile => {
    const message = removeEntry(lockfile.path);
    return message === undefined
      ? { message: null, path: lockfile.path, status: 'deleted' }
      : { message, path: lockfile.path, status: 'failed' };
  });

  return { ...plan, directories, lockfiles: lockfiles ?? null, outcome: 'applied' };
}

/**
 * Decides whether a `node_modules` directory is kept and why, measuring it only when it is a candidate. A directory
 * whose project cannot be read, or whose tracked files git cannot list, is reported and kept.
 */
function classify(dir: string, context: ClassifyContext): RmDirectory {
  const kept = { bytes: null, lastActivityAt: null, message: null, path: dir, pattern: null };

  const tracked = context.findTrackedFiles(dir);
  if ('failure' in tracked) {
    context.warnUnreadable(dir, tracked.failure);
    return { ...kept, status: 'unreadable' };
  }
  if (tracked.tracked) return { ...kept, status: 'tracked' };

  const projectDir = path.dirname(dir);
  try {
    const reason = findKeepReason(projectDir, context);
    if (reason !== undefined) return { ...kept, ...reason };
  } catch (error) {
    context.warnUnreadable(projectDir, describeError(error));
    return { ...kept, status: 'unreadable' };
  }

  return {
    ...kept,
    bytes: measureDiskUsage(dir, context.seenInodes, {
      onUnreadable: (entry, error) => context.warnUnreadable(entry, describeError(error)),
    }),
    status: 'candidate',
  };
}

interface ClassifyContext {
  /** The span within which activity keeps a directory, or undefined without the guard. */
  readonly activeWindowMs: number | undefined;
  readonly entries: Parameters<typeof findProtectingPattern>[1];
  readonly findTrackedFiles: RmModulesEffects['findTrackedFiles'];
  readonly now: number;
  readonly seenInodes: Set<string>;
  readonly warnUnreadable: (entry: string, message: string) => void;
}

/** Finds why a project's `node_modules` is kept, protection or recent activity, or undefined when it is not kept. */
function findKeepReason(projectDir: string, context: ClassifyContext): KeepReason | undefined {
  if (context.entries.length > 0) {
    // A pattern may name the project through a symlink, as the path was given, or by its real path.
    const protecting =
      findProtectingPattern(projectDir, context.entries) ??
      findProtectingPattern(fs.realpathSync(projectDir), context.entries);
    if (protecting !== undefined) return { pattern: protecting.pattern, status: 'protected' };
  }

  if (context.activeWindowMs !== undefined) {
    const { time } = findLastActivity(projectDir);
    if (context.now - time < context.activeWindowMs) {
      return { lastActivityAt: new Date(time).toISOString(), status: 'active' };
    }
  }

  return undefined;
}

/** Lists the lockfiles present in a directory as deletion candidates. */
function findLockfiles(dir: string): RmLockfile[] {
  return LOCKFILES.map((name) => path.join(dir, name))
    .filter((file) => fs.lstatSync(file, { throwIfNoEntry: false }) !== undefined)
    .map((file) => ({ message: null, path: file, status: 'candidate' }));
}

/** Why a project's `node_modules` is kept. */
type KeepReason =
  | { readonly lastActivityAt: string; readonly status: 'active' }
  | { readonly pattern: string; readonly status: 'protected' };

/**
 * Finds every `node_modules` directory under the path and decides whether each is kept, and why, or is a candidate
 * for deletion, measuring the candidates, and lists the path's lockfiles under `withLockfile`.
 */
function planRmModules(options: RmModulesOptions, effects: RmModulesEffects, now: number): RmModulesResult {
  const activeDays = options.activeDays ?? null;
  if (fs.statSync(options.path, { throwIfNoEntry: false })?.isDirectory() !== true) {
    return {
      activeDays,
      directories: [],
      lockfiles: null,
      outcome: 'not-applicable',
      path: options.path,
      protectList: null,
      reason: `${options.path} is not an existing directory; nothing to delete.`,
      warnings: [],
    };
  }

  const entries =
    options.protectList === undefined
      ? []
      : readProtectList({ filePath: options.protectList, homeDir: effects.homeDir }).entries;

  const warnings: RmWarning[] = [];
  function warnUnreadable(entry: string, message: string): void {
    warnings.push({ message, path: entry });
  }
  const dirs = listNodeModulesDirs(options.path, {
    onUnreadable: (dir, error) => warnUnreadable(dir, describeError(error)),
  });
  const context: ClassifyContext = {
    activeWindowMs: activeDays === null ? undefined : activeDays * DAY_MS,
    entries,
    findTrackedFiles: effects.findTrackedFiles,
    now,
    seenInodes: new Set<string>(),
    warnUnreadable,
  };

  return {
    activeDays,
    directories: dirs.map((dir) => classify(dir, context)),
    lockfiles: options.withLockfile ? findLockfiles(options.path) : null,
    outcome: 'planned',
    path: options.path,
    protectList: options.protectList ?? null,
    reason: null,
    warnings,
  };
}

/** Deletes a file or directory tree, returning why it failed, or undefined when it succeeded. */
function removeEntry(entry: string): string | undefined {
  try {
    fs.rmSync(entry, { recursive: true });
    return undefined;
  } catch (error) {
    return describeError(error);
  }
}

/** Returns the exit code for an `rm-modules` result. */
function resolveRmModulesExitCode(result: RmModulesResult): number {
  switch (result.outcome) {
    case 'applied': {
      const entries = [...result.directories, ...(result.lockfiles ?? [])];
      return entries.some((entry) => entry.status === 'failed') ? EXIT_FAILED : EXIT_OK;
    }
    case 'not-applicable':
      return EXIT_NOT_APPLICABLE;
    case 'planned':
      return EXIT_OK;
  }
}

// endregion | Helpers
