import type { RmDirectory, RmModulesResult, ScannedRm } from './runRmModules.ts';
import type { RenderedText } from './thor-node-result.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const DECIMAL_UNITS = ['kB', 'MB', 'GB', 'TB'];
const KILO = 1000;
const LOCKFILE = 'lockfile';
const SKIPPED = 'skipped';

/** Renders the count of directories and their total measured size. */
export function describeDirectoriesTotal(directories: readonly RmDirectory[]): string {
  const count = directories.length;
  const bytes = directories.reduce((total, directory) => total + (directory.bytes ?? 0), 0);

  return `${count} ${count === 1 ? 'directory' : 'directories'} totaling ${formatBytes(bytes)}`;
}

/**
 * Renders the protect-list in use, when one applies, and one line per directory and lockfile: a directory's size, or
 * `skipped`, or `lockfile`, right-aligned, then the path and any reason that keeps it. A blank line separates the
 * listing from the summary.
 */
export function renderRmListing(result: ScannedRm, now: number): string {
  const { directories, protectList } = result;
  const lockfiles = result.lockfiles ?? [];
  const rows = [
    ...directories.map((directory) => ({
      label: directory.bytes === null ? SKIPPED : formatBytes(directory.bytes),
      text: `${directory.path}${describeKeepReason(directory, now)}`,
    })),
    ...lockfiles.map((lockfile) => ({ label: LOCKFILE, text: lockfile.path })),
  ];
  const width = Math.max(0, ...rows.map((row) => row.label.length));
  const lines = [
    ...(protectList === null ? [] : [`protect-list: ${protectList}`]),
    ...rows.map((row) => `${row.label.padStart(width)}  ${row.text}`),
  ];

  return lines.length === 0 ? '' : `${lines.join('\n')}\n\n`;
}

/**
 * Renders the text of an `rm-modules` result that follows the listing: the totals on stdout, and on stderr each failed
 * deletion or the reason that the command does not apply.
 */
export function renderRmSummary(result: RmModulesResult): RenderedText {
  if (result.outcome === 'not-applicable') return { stderr: `${result.reason}\n`, stdout: '' };

  const skippedCount = result.directories.filter((directory) => directory.bytes === null).length;
  const lockfiles = result.lockfiles ?? [];

  if (result.outcome === 'planned') {
    const candidates = result.directories.filter((directory) => directory.status === 'candidate');
    const lockfileClause =
      lockfiles.length === 0 ? '' : `; ${describeLockfileCount(lockfiles.length)} would be deleted`;

    return {
      stderr: '',
      stdout: `${describeDirectoriesTotal(candidates)} would be deleted; ${skippedCount} ${SKIPPED}${lockfileClause}\n`,
    };
  }

  const deleted = result.directories.filter((directory) => directory.status === 'deleted');
  const deletedLockfiles = lockfiles.filter((lockfile) => lockfile.status === 'deleted');
  const failures = [...result.directories, ...lockfiles]
    .filter((entry) => entry.status === 'failed')
    .map((entry) => `failed to delete ${entry.path}: ${entry.message}\n`);
  const lockfileClause = lockfiles.length === 0 ? '' : `; ${describeLockfileCount(deletedLockfiles.length)} deleted`;

  return {
    stderr: failures.join(''),
    stdout: `${describeDirectoriesTotal(deleted)} deleted; ${skippedCount} ${SKIPPED}${lockfileClause}\n`,
  };
}

// region | Helpers

/** Renders an age in whole days, rounded down. */
function describeAge(ageMs: number): string {
  const days = Math.floor(ageMs / DAY_MS);
  if (days < 1) return 'today';

  return days === 1 ? '1 day ago' : `${days} days ago`;
}

/** Renders why a directory is kept, or nothing for one that is not. */
function describeKeepReason(directory: RmDirectory, now: number): string {
  switch (directory.status) {
    case 'active':
      return ` (active ${describeAge(now - Date.parse(directory.lastActivityAt))})`;
    case 'protected':
      return ` (protected by ${directory.pattern})`;
    case 'tracked':
      return ' (contains files tracked by git)';
    case 'unreadable':
      return ' (unreadable)';
    case 'candidate':
    case 'deleted':
    case 'failed':
      return '';
  }
}

/** Renders a count of lockfiles. */
function describeLockfileCount(count: number): string {
  return `${count} ${count === 1 ? LOCKFILE : `${LOCKFILE}s`}`;
}

/** Renders a byte count in decimal units with one decimal place. */
function formatBytes(bytes: number): string {
  if (bytes < KILO) return `${bytes} B`;

  let value = bytes / KILO;
  let unitIndex = 0;
  while (value >= KILO && unitIndex < DECIMAL_UNITS.length - 1) {
    value /= KILO;
    unitIndex += 1;
  }

  return `${value.toFixed(1)} ${DECIMAL_UNITS[unitIndex]}`;
}

// endregion | Helpers
