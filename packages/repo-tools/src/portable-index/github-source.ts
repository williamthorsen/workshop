import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isRecord } from '@williamthorsen/toolbelt.objects';

/** Builds a source that reads repositories from GitHub through `gh`, running `gh` and `tar` under the given environment. */
export function createGhPortableSource(env: Readonly<Record<string, string | undefined>>): PortableSource {
  return {
    extractTree: (repo, commit, dir) => extractTarball(env, repo, commit, dir),
    readHeads: (repos) => readHeads(env, repos),
  };
}

/** The default branch's head and the visibility of one repository, as GitHub reports them. */
export interface RepositoryHead {
  commit: string;
  defaultBranch: string;
  /** GitHub's visibility, lowercased: `public`, `private`, or `internal`. */
  visibility: string;
}

/** Reads repositories from their remote, injected so that tests supply their own. */
export interface PortableSource {
  /** Extracts a repository's tree at a commit into `dir`, returning the reason for a failure. */
  extractTree: (repo: string, commit: string, dir: string) => string | undefined;
  /** Returns each repository's head, keyed by its `owner/name` path, or the reason that it cannot be read. */
  readHeads: (repos: readonly string[]) => Record<string, RepositoryHead | string>;
}

// region | Helpers

/** Builds the GraphQL query that reads every repository's visibility and default-branch head under an alias. */
function buildHeadsQuery(repos: readonly string[]): string {
  const fields = repos.map((repo, index) => {
    const [owner = '', name = ''] = repo.split('/', 2);
    return `r${index}: repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { visibility defaultBranchRef { name target { oid } } }`;
  });
  return `query { ${fields.join(' ')} }`;
}

/** Returns the first line of `gh`'s stderr, or a generic reason when it printed nothing. */
function describeGhFailure(stderr: string): string {
  return stderr.trim().split('\n', 1)[0] || 'gh failed without a message';
}

/** Downloads a repository's tarball at a commit and extracts it into `dir` without its top-level directory. */
function extractTarball(
  env: Readonly<Record<string, string | undefined>>,
  repo: string,
  commit: string,
  dir: string,
): string | undefined {
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'thor-repo-tarball-'));
  try {
    const archive = path.join(scratch, 'archive.tar.gz');
    const fd = fs.openSync(archive, 'w');
    let download;
    try {
      download = spawnSync('gh', ['api', `repos/${repo}/tarball/${commit}`], {
        encoding: 'utf8',
        env,
        stdio: ['ignore', fd, 'pipe'],
      });
    } finally {
      fs.closeSync(fd);
    }
    if (download.error !== undefined) return `cannot run gh: ${download.error.message}`;
    if (download.status !== 0) return describeGhFailure(download.stderr);

    fs.mkdirSync(dir, { recursive: true });
    const extraction = spawnSync('tar', ['-xzf', archive, '-C', dir, '--strip-components', '1'], {
      encoding: 'utf8',
      env,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    if (extraction.error !== undefined) return `cannot run tar: ${extraction.error.message}`;
    if (extraction.status !== 0) return `cannot extract the tarball: ${describeGhFailure(extraction.stderr)}`;
    return undefined;
  } finally {
    fs.rmSync(scratch, { force: true, recursive: true });
  }
}

/** Maps every repository to the same failure. */
function failAll(repos: readonly string[], reason: string): Record<string, string> {
  return Object.fromEntries(repos.map((repo) => [repo, reason]));
}

/** Returns the head that one aliased GraphQL field reports, or the reason that it does not report one. */
function parseHead(field: unknown): RepositoryHead | string {
  if (!isRecord(field)) return 'not found on GitHub';
  const branch = field['defaultBranchRef'];
  if (!isRecord(branch)) return 'has no default branch';
  const target = branch['target'];
  const commit = isRecord(target) ? target['oid'] : undefined;
  const name = branch['name'];
  const visibility = field['visibility'];
  if (typeof commit !== 'string' || typeof name !== 'string' || typeof visibility !== 'string') {
    return 'GitHub returned an unexpected response';
  }
  return { commit, defaultBranch: name, visibility: visibility.toLowerCase() };
}

/** Reads every repository's head in one GraphQL request, reporting a failed request as a failure of every repository. */
function readHeads(
  env: Readonly<Record<string, string | undefined>>,
  repos: readonly string[],
): Record<string, RepositoryHead | string> {
  if (repos.length === 0) return {};

  const result = spawnSync('gh', ['api', 'graphql', '-f', `query=${buildHeadsQuery(repos)}`], {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error !== undefined) return failAll(repos, `cannot run gh: ${result.error.message}`);

  // A repository that GraphQL cannot resolve makes `gh` exit non-zero while the body still contains the others' data.
  let body: unknown;
  try {
    body = JSON.parse(result.stdout);
  } catch {
    return failAll(repos, describeGhFailure(result.stderr));
  }
  const data = isRecord(body) ? body['data'] : undefined;
  if (!isRecord(data)) return failAll(repos, describeGhFailure(result.stderr));
  return Object.fromEntries(repos.map((repo, index) => [repo, parseHead(data[`r${index}`])]));
}

// endregion | Helpers
