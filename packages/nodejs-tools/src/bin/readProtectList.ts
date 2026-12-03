import fs from 'node:fs';
import path from 'node:path';

import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';

const GLOB_SEGMENT = /[*?[\]{}]/;

/**
 * Parses protect-list text into its patterns, skipping blank lines and `#` comments. A pattern must be absolute or
 * start with `~`, which expands to `homeDir`.
 *
 * @internal
 */
export function parseProtectList(text: string, homeDir: string): ProtectEntry[] {
  const entries: ProtectEntry[] = [];

  for (const [index, rawLine] of text.split(/\r?\n/).entries()) {
    const pattern = rawLine.trim();
    if (pattern === '' || pattern.startsWith('#')) continue;

    const expanded = expandHome(pattern, homeDir);
    if (!path.isAbsolute(expanded)) {
      throw new UsageError(`Protect-list line ${index + 1} is neither absolute nor ~-prefixed: ${pattern}`);
    }
    entries.push({ glob: trimTrailingSlashes(expanded), pattern });
  }

  return entries;
}

export interface ProtectEntry {
  /** The pattern with `~` expanded, as matched against absolute paths. */
  readonly glob: string;
  /** The pattern as written in the file. */
  readonly pattern: string;
  /** The glob with its leading directories before the first wildcard resolved through symlinks, when that differs. */
  readonly resolvedGlob?: string;
}

export interface ProtectList {
  readonly entries: readonly ProtectEntry[];
}

/**
 * Reads a protect-list file. A missing file is a usage error, since a mistyped path would otherwise remove every
 * protection.
 *
 * @internal
 */
export function readProtectList(options: ReadProtectListOptions): ProtectList {
  const { filePath, homeDir } = options;

  let text: string;
  try {
    text = fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (isNotFoundError(error)) throw new UsageError(`Protect-list not found: ${filePath}`, { cause: error });

    throw new UsageError(`Cannot read protect-list ${filePath}: ${describeError(error)}`, { cause: error });
  }

  return { entries: parseProtectList(text, homeDir).map(addResolvedGlob) };
}

export interface ReadProtectListOptions {
  readonly filePath: string;
  readonly homeDir: string;
}

// region | Helpers

/**
 * Adds the glob as its leading directories before the first wildcard resolve through symlinks, so that a pattern
 * written through a symlink matches a path reported by its real location. Leaves an entry whose directories do not
 * exist, or resolve to themselves, as it is.
 */
function addResolvedGlob(entry: ProtectEntry): ProtectEntry {
  const segments = entry.glob.split('/');
  const wildcardIndex = segments.findIndex((segment) => GLOB_SEGMENT.test(segment));
  const fixedCount = wildcardIndex === -1 ? segments.length : wildcardIndex;
  const fixed = segments.slice(0, fixedCount).join('/') || '/';

  let real: string;
  try {
    real = fs.realpathSync(fixed);
  } catch {
    return entry;
  }
  if (real === fixed) return entry;

  return { ...entry, resolvedGlob: path.join(real, ...segments.slice(fixedCount)) };
}

/** Expands a leading `~` segment to the home directory. */
function expandHome(pattern: string, homeDir: string): string {
  if (pattern === '~') return homeDir;
  if (pattern.startsWith('~/')) return path.join(homeDir, pattern.slice(2));

  return pattern;
}

/** Reports whether a thrown value is a system error for a missing file. */
function isNotFoundError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** Removes trailing slashes, keeping a lone root slash. */
function trimTrailingSlashes(glob: string): string {
  const trimmed = glob.replace(/\/+$/, '');

  return trimmed === '' ? '/' : trimmed;
}

// endregion | Helpers
