import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import { parsePortableIndex } from './compile-index.ts';
import type { IndexFetcher } from './index-fetcher.ts';
import {
  formatSource,
  type GitHubFile,
  resolveIndexSource,
  type SourceFailure,
  type SourceInput,
} from './index-location.ts';
import type { PortableIndex } from './index-schema.ts';

/**
 * Resolves and loads the index that the settings name, returning it with the warnings that its loading raised, or the
 * failure and its exit status.
 */
export function openIndex(input: OpenInput): LoadedIndex | SourceFailure {
  const resolved = resolveIndexSource(input);
  if ('message' in resolved) return resolved;
  const { source } = resolved;
  const label = formatSource(source, input.home);

  if (source.kind === 'local') {
    let text: string;
    try {
      text = fs.readFileSync(source.path, 'utf8');
    } catch (error) {
      return { message: `cannot read ${label}, from ${resolved.origin}: ${describeError(error)}`, status: 1 };
    }
    const index = parsePortableIndex(text);
    return typeof index === 'string' ? describeInvalidIndex(label, index) : { index, warnings: [] };
  }
  return loadGitHubIndex(input, source.file, label);
}

/** The index and the warnings, such as a fallback to a cached copy, that its loading raised. */
export interface LoadedIndex {
  index: PortableIndex;
  warnings: string[];
}

/** The settings, the environment, and the fetcher with which the index is opened. */
export interface OpenInput extends SourceInput {
  fetcher: IndexFetcher;
}

// region | Helpers

/** Returns the failure of an invalid index, which for another schema version asks for another `thor-repo`. */
function describeInvalidIndex(label: string, reason: string): SourceFailure {
  const advice = reason.startsWith('has schema') ? '; install the thor-repo version that reads it' : '';
  return { message: `${label} ${reason}${advice}`, status: 1 };
}

/** Fetches a GitHub-hosted index, revalidating a cached copy by its ETag and falling back to it when the fetch fails. */
function loadGitHubIndex(input: OpenInput, file: GitHubFile, label: string): LoadedIndex | SourceFailure {
  const warnings: string[] = [];
  const cacheDir = resolveCacheDir(input.env, input.home);
  if (cacheDir === undefined) warnings.push('HOME and XDG_CACHE_HOME are unset, so the index is not cached');

  const key = crypto.createHash('sha256').update(`${file.repo}:${file.ref}:${file.path}`).digest('hex').slice(0, 16);
  const indexFile = cacheDir === undefined ? undefined : path.join(cacheDir, `${key}.json`);
  const etagFile = cacheDir === undefined ? undefined : path.join(cacheDir, `${key}.etag`);
  const cached = indexFile === undefined ? undefined : readCachedIndex(indexFile);
  const etag = cached === undefined || etagFile === undefined ? undefined : readOptionalText(etagFile);

  const outcome = input.fetcher(file, etag);
  if (typeof outcome === 'string') {
    if (cached === undefined) return { message: `cannot fetch ${label}: ${outcome}`, status: 1 };
    warnings.push(`cannot fetch ${label}: ${outcome}; using the cached copy compiled at ${cached.compiledAt}`);
    return { index: cached, warnings };
  }
  if (outcome.status === 'unmodified' && cached !== undefined) return { index: cached, warnings };
  if (outcome.status === 'unmodified')
    return { message: `cannot fetch ${label}: GitHub reported no change`, status: 1 };

  const index = parsePortableIndex(outcome.body);
  if (typeof index === 'string') return describeInvalidIndex(label, index);
  if (cacheDir !== undefined && indexFile !== undefined && etagFile !== undefined) {
    const failure = writeCache(cacheDir, indexFile, etagFile, outcome.body, outcome.etag);
    if (failure !== undefined) warnings.push(`cannot cache ${label} in ${cacheDir}: ${failure}`);
  }
  return { index, warnings };
}

/** Reads and validates a cached index, returning `undefined` when it is absent or invalid. */
function readCachedIndex(file: string): PortableIndex | undefined {
  const text = readOptionalText(file);
  if (text === undefined) return undefined;
  const index = parsePortableIndex(text);
  return typeof index === 'string' ? undefined : index;
}

/** Reads a file's trimmed text, or returns `undefined` when it cannot be read or is empty. */
function readOptionalText(file: string): string | undefined {
  try {
    return fs.readFileSync(file, 'utf8').trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Returns the cache directory under `XDG_CACHE_HOME`, else under `~/.cache`, or `undefined` when neither is known. */
function resolveCacheDir(env: Readonly<Record<string, string | undefined>>, home: string): string | undefined {
  const base = env['XDG_CACHE_HOME'] || (home === '' ? undefined : path.join(home, '.cache'));
  return base === undefined ? undefined : path.join(base, 'thor-repo');
}

/** Writes a file beside its target and renames it into place. */
function writeAtomically(target: string, text: string): void {
  const temporary = `${target}.${crypto.randomBytes(3).toString('hex')}`;
  fs.writeFileSync(temporary, text, { flag: 'wx' });
  fs.renameSync(temporary, target);
}

/** Writes the index and its ETag to the cache, each beside its file and renamed into place, returning a failure. */
function writeCache(
  cacheDir: string,
  indexFile: string,
  etagFile: string,
  body: string,
  etag: string | undefined,
): string | undefined {
  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    writeAtomically(indexFile, body);
    if (etag === undefined) fs.rmSync(etagFile, { force: true });
    else writeAtomically(etagFile, `${etag}\n`);
    return undefined;
  } catch (error) {
    return describeError(error);
  }
}

// endregion | Helpers
