import { spawnSync } from 'node:child_process';

import type { GitHubFile } from './index-location.ts';

/** Builds a fetcher that reads a file's raw content through `gh api`, conditionally on an ETag when one is given. */
export function createGhIndexFetcher(env: Readonly<Record<string, string | undefined>>): IndexFetcher {
  return (file, etag) => {
    const endpoint = `repos/${file.repo}/contents/${file.path.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(file.ref)}`;
    const headers = ['-H', 'Accept: application/vnd.github.raw'];
    if (etag !== undefined) headers.push('-H', `If-None-Match: ${etag}`);
    const result = spawnSync('gh', ['api', '--include', ...headers, endpoint], {
      encoding: 'utf8',
      env,
      maxBuffer: MAX_RESPONSE_BYTES,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (result.error !== undefined) return `cannot run gh: ${result.error.message}`;

    const response = parseIncludedResponse(result.stdout);
    if (response?.status === 304) return { status: 'unmodified' };
    if (response?.status === 200 && result.status === 0) {
      return { body: response.body, etag: response.headers.get('etag'), status: 'modified' };
    }
    return result.stderr.trim().split('\n', 1)[0] || `gh failed with exit status ${String(result.status)}`;
  };
}

/** The outcome of a fetch: new content and its ETag, the cached content still current, or the reason for a failure. */
export type FetchOutcome =
  string | { body: string; etag: string | undefined; status: 'modified' } | { status: 'unmodified' };

/** Fetches a GitHub file, conditionally on the ETag of a cached copy; injected so that tests supply their own. */
export type IndexFetcher = (file: GitHubFile, etag: string | undefined) => FetchOutcome;

/**
 * Splits the output of `gh api --include` into its HTTP status, its headers keyed in lowercase, and its body, or
 * returns `undefined` when it does not start with a status line.
 */
export function parseIncludedResponse(
  output: string,
): { body: string; headers: Map<string, string>; status: number } | undefined {
  const separator = /\r?\n\r?\n/.exec(output);
  const head = separator === null ? output : output.slice(0, separator.index);
  const body = separator === null ? '' : output.slice(separator.index + separator[0].length);
  const [statusLine = '', ...headerLines] = head.split(/\r?\n/);

  const status = /^HTTP\/[\d.]+ (\d{3})/.exec(statusLine)?.[1];
  if (status === undefined) return undefined;
  const headers = new Map<string, string>();
  for (const line of headerLines) {
    const colon = line.indexOf(':');
    if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return { body, headers, status: Number(status) };
}

// region | Helpers

/** The largest response that a fetch accepts, well above an index of every registered repository. */
const MAX_RESPONSE_BYTES = 64 * 1024 * 1024;

// endregion | Helpers
