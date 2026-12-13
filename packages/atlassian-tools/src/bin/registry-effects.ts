import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import process from 'node:process';

/** How long `thor-repo list` may run before the listing is abandoned. */
const LIST_TIMEOUT_MS = 10_000;

/** A repo of the registry that is cloned on this machine, with its path as the registry writes it. */
export interface RegisteredRepo {
  readonly name: string;
  readonly path: string;
}

/** The registered repos, or the reason that they could not be listed. */
export type RegistryListing = { readonly repos: readonly RegisteredRepo[] } | { readonly failure: string };

/**
 * Lists the repos of the machine-local registry that are cloned on this machine, through `thor-repo list --json`
 * found on the `PATH` of `env`. An entry without a `name` and a `path` is skipped.
 *
 * @internal
 */
export function listRegisteredRepos(env: NodeJS.ProcessEnv = process.env): RegistryListing {
  const result = spawnSync('thor-repo', ['list', '--json'], {
    encoding: 'utf8',
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: LIST_TIMEOUT_MS,
  });

  const failure = describeSpawnFailure(result);
  if (failure !== undefined) return { failure };

  let parsed: unknown;
  try {
    parsed = JSON.parse(result.stdout);
  } catch {
    return { failure: 'thor-repo list printed output that is not JSON' };
  }
  if (!isRecord(parsed) || !Array.isArray(parsed['repos'])) {
    return { failure: 'thor-repo list printed JSON without a `repos` array' };
  }

  return { repos: parsed['repos'].flatMap(readRegisteredRepo) };
}

// region | Helpers

/** Names why `thor-repo` did not list the registry, or returns `undefined` when it exited 0. */
function describeSpawnFailure(result: SpawnSyncReturns<string>): string | undefined {
  const code = readErrorCode(result.error);
  if (code === 'ENOENT') return 'thor-repo is not on PATH';
  if (code === 'ETIMEDOUT') return `thor-repo list did not finish within ${LIST_TIMEOUT_MS / 1000}s`;
  if (result.error !== undefined) return `thor-repo list could not run: ${result.error.message}`;
  if (result.status !== 0) {
    const detail = result.stderr.trim().split('\n', 1)[0];
    const exit = result.status === null ? `was stopped by ${result.signal ?? 'a signal'}` : `exited ${result.status}`;

    return detail === undefined || detail === '' ? `thor-repo list ${exit}` : `thor-repo list ${exit}: ${detail}`;
  }

  return undefined;
}

/** Reports whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads the `code` of a system error, which `spawnSync` sets on a launch failure and a timeout. */
function readErrorCode(error: Error | undefined): unknown {
  return error !== undefined && 'code' in error ? error.code : undefined;
}

/** Reads an entry's name and path, yielding nothing for an entry that lacks either. */
function readRegisteredRepo(entry: unknown): RegisteredRepo[] {
  if (!isRecord(entry)) return [];

  const { name, path } = entry;

  return typeof name === 'string' && typeof path === 'string' && name !== '' && path !== '' ? [{ name, path }] : [];
}

// endregion | Helpers
