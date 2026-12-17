import { createHash } from 'node:crypto';
import fs from 'node:fs';

import { type Invocation, runTolerantly } from './invocation.ts';
import type { RunningProfile } from './quit.ts';

/** A tab as `/json/list` lists it. */
interface PageTarget {
  id: string;
  title: string;
  type: 'page';
  url: string;
}

/**
 * Returns a digest of what a browser shows and has written, which changes when a tab opens or closes, a page's URL or
 * title changes, or the browser writes its session or history files, or `undefined` when either half cannot be read.
 *
 * The digest holds neither the URLs nor the titles, so a record that stores it does not copy the browsing.
 */
export function readActivitySignature(invocation: Invocation, profile: RunningProfile): string | undefined {
  if (profile.port === undefined) return undefined;
  const targets = readPageTargets(invocation, profile.port);
  if (targets === undefined) return undefined;
  const files = readNewestFileTime(`${invocation.profilesDir}/${profile.name}/Default`);
  if (files === undefined) return undefined;
  return createHash('sha256').update(JSON.stringify({ files, targets })).digest('hex');
}

// region | Helpers

/** Reports whether the value is an error that names a missing file. */
function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/** Reports whether the value is a page target as `/json/list` lists it. */
function isPageTarget(value: unknown): value is PageTarget {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'title' in value &&
    typeof value.title === 'string' &&
    'type' in value &&
    value.type === 'page' &&
    'url' in value &&
    typeof value.url === 'string'
  );
}

/**
 * Returns the newest modification time, in milliseconds, among `History`, the `Sessions` directory, and the files
 * directly inside it, `null` when none exists, or `undefined` when one cannot be read for another reason.
 */
function readNewestFileTime(defaultDir: string): number | null | undefined {
  const sessionsDir = `${defaultDir}/Sessions`;
  let paths = [`${defaultDir}/History`, sessionsDir];
  try {
    paths = [...paths, ...fs.readdirSync(sessionsDir).map((name) => `${sessionsDir}/${name}`)];
  } catch (error) {
    if (!isMissingFileError(error)) return undefined;
  }
  let newest: number | null = null;
  for (const path of paths) {
    try {
      newest = Math.max(newest ?? 0, fs.statSync(path).mtimeMs);
    } catch (error) {
      if (!isMissingFileError(error)) return undefined;
    }
  }
  return newest;
}

/** Returns the id, URL, and title of each page target that `/json/list` reports, sorted by id. */
function readPageTargets(invocation: Invocation, port: string): string[][] | undefined {
  const url = `http://127.0.0.1:${port}/json/list`;
  const result = runTolerantly(invocation, 'curl', ['--silent', '--fail', '--max-time', '2', url]);
  if (result.status !== 0) return undefined;
  let listing: unknown;
  try {
    listing = JSON.parse(result.stdout);
  } catch {
    return undefined;
  }
  if (!Array.isArray(listing)) return undefined;
  return listing
    .filter((target) => isPageTarget(target))
    .map((target) => [target.id, target.url, target.title])
    .toSorted(([left = ''], [right = '']) => left.localeCompare(right));
}

// endregion | Helpers
