import { spawnSync, type SpawnSyncReturns } from 'node:child_process';

import { isRecord } from '@williamthorsen/toolbelt.objects';

/**
 * Creates a client that runs the first `vercel` on the `PATH` of `env`, in `scope` when one is given. Every method
 * reports a failure as an outcome: Nothing throws.
 */
export function createVercelClient({ env, scope }: VercelClientOptions): VercelClient {
  const scopeArgs = scope === undefined ? [] : ['--scope', scope];

  function runVercel(args: readonly string[], input?: string): SpawnSyncReturns<string> {
    return spawnSync('vercel', [...args, ...scopeArgs], { encoding: 'utf8', env, input: input ?? '' });
  }

  return {
    findProductionDeployment(project) {
      const result = runVercel(['list', project, '--environment', 'production', '--status', 'READY', '--json']);
      const failure = toFailure(result);
      if (failure !== undefined) return failure;

      const deployments = readDeployments(result.stdout);
      if (deployments === undefined) {
        return { kind: 'failed', detail: 'vercel list returned output of an unexpected shape' };
      }
      const newest = deployments.toSorted((left, right) => right.createdAt - left.createdAt)[0];

      return newest === undefined ? { kind: 'absent' } : { kind: 'found', url: `https://${newest.url}` };
    },

    listVariableEntries(project, name) {
      const result = runVercel(['env', 'ls', '--project', project, '--json']);
      const failure = toFailure(result);
      if (failure !== undefined) return failure;

      const data = parseJson(result.stdout);
      const envs = isRecord(data) ? data['envs'] : undefined;
      if (!Array.isArray(envs)) {
        return { kind: 'failed', detail: 'vercel env ls returned output of an unexpected shape' };
      }

      const entries = envs
        .filter(isListedVariable)
        .filter((entry) => entry.key === name)
        .map((entry) => ({
          createdAt: entry.createdAt,
          gitBranch: typeof entry.gitBranch === 'string' ? entry.gitBranch : undefined,
          targets: entry.target,
          updatedAt: entry.updatedAt,
        }));
      return { kind: 'ok', entries };
    },

    redeploy(url) {
      const result = runVercel(['redeploy', url]);
      const failure = toFailure(result);
      if (failure !== undefined) return failure;

      const deployedUrl = result.stdout
        .split('\n')
        .map((line) => line.trim())
        .findLast((line) => line.startsWith('https://'));
      return { kind: 'ok', url: deployedUrl };
    },

    setSensitiveVariable({ name, project, value }) {
      const result = runVercel(
        [
          'env',
          'add',
          name,
          '--environment',
          'production,preview',
          '--sensitive',
          '--force',
          '--yes',
          '--project',
          project,
        ],
        value,
      );
      return toFailure(result) ?? { kind: 'ok' };
    },
  };
}

/** The methods that `provision-sender` calls on Vercel. */
export interface VercelClient {
  /** Returns the URL of the newest READY production deployment of `project`. */
  readonly findProductionDeployment: (
    project: string,
  ) => VercelFailure | { kind: 'absent' } | { kind: 'found'; url: string };
  /** Returns the entries of one variable of `project`, one per set of environments that it is defined for. */
  readonly listVariableEntries: (
    project: string,
    name: string,
  ) => VercelFailure | { kind: 'ok'; entries: VariableEntry[] };
  /** Rebuilds a deployment and waits until the new one is ready, returning its URL when `vercel` prints one. */
  readonly redeploy: (url: string) => VercelFailure | { kind: 'ok'; url: string | undefined };
  /** Sets a sensitive variable for Production and Preview, passing its value on stdin. */
  readonly setSensitiveVariable: (input: { name: string; project: string; value: string }) => VercelOutcome;
}

/** The options of `createVercelClient`. */
export interface VercelClientOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly scope?: string | undefined;
}

/** One entry of a variable: the environments and the Git branch for which it holds a value, and when it changed. */
export interface VariableEntry {
  readonly createdAt: number;
  readonly gitBranch: string | undefined;
  readonly targets: readonly string[];
  readonly updatedAt: number;
}

/** A failed call: `vercel` missing from the `PATH`, or a call that failed. */
export type VercelFailure = { readonly kind: 'missing' } | { readonly kind: 'failed'; readonly detail: string };

/** The outcome of a call that does not return data. */
export type VercelOutcome = VercelFailure | { kind: 'ok' };

// region | Helpers

/** Reports whether a listed deployment has the creation time and URL that the lookup reads. */
function isListedDeployment(entry: unknown): entry is { createdAt: number; url: string } {
  return isRecord(entry) && typeof entry['createdAt'] === 'number' && typeof entry['url'] === 'string';
}

/** Reports whether a listed variable has the fields that the entry lookup reads. */
function isListedVariable(
  entry: unknown,
): entry is { createdAt: number; gitBranch?: unknown; key: string; target: string[]; updatedAt: number } {
  return (
    isRecord(entry) &&
    typeof entry['key'] === 'string' &&
    typeof entry['createdAt'] === 'number' &&
    typeof entry['updatedAt'] === 'number' &&
    Array.isArray(entry['target']) &&
    entry['target'].every((target) => typeof target === 'string')
  );
}

/** Parses `vercel`'s JSON output, returning `undefined` for unparsable output. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Returns the deployments in `vercel list --json` output, or `undefined` when its shape is unexpected. */
function readDeployments(text: string): { createdAt: number; url: string }[] | undefined {
  const data = parseJson(text);
  const deployments = isRecord(data) ? data['deployments'] : undefined;
  if (!Array.isArray(deployments)) return undefined;

  return deployments.filter(isListedDeployment);
}

/** Converts a spawn result into a failure, or returns `undefined` when the call succeeded. */
function toFailure(result: SpawnSyncReturns<string>): VercelFailure | undefined {
  if (result.error !== undefined) {
    if ('code' in result.error && result.error.code === 'ENOENT') return { kind: 'missing' };
    return { kind: 'failed', detail: result.error.message };
  }
  if (result.status === 0) return undefined;

  const lines = result.stderr
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  return {
    kind: 'failed',
    detail: lines.at(-1) ?? `vercel exited with ${result.status ?? result.signal ?? 'an unknown status'}`,
  };
}

// endregion | Helpers
