import { isRecord } from '@williamthorsen/toolbelt.objects';

import { parseConsumerAddress } from './parseConsumerAddress.ts';
import type { ConsumerCliResult, RunConsumerCli } from './runConsumerCli.ts';

/**
 * Makes the pushed values take effect at their consumers: redeploys the production deployment of each Vercel project
 * to which a value was pushed, once however many of its variables were written, and waits until the redeployed
 * deployment serves production. A GitHub consumer reads its secret on each workflow run, so it needs no step.
 */
export async function takeEffect(
  pushedAddresses: readonly string[],
  { runCli, sleep }: TakeEffectOptions,
): Promise<DeploymentOutcome[]> {
  const outcomes: DeploymentOutcome[] = [];
  for (const { project, team } of listVercelProjects(pushedAddresses)) {
    outcomes.push(await redeployProject(team, project, { runCli, sleep }));
  }

  return outcomes;
}

/** How one project's redeploy ended: serving production, redeployed but not serving it, or failed at a step. */
export type DeploymentOutcome =
  | { readonly project: string; readonly status: 'serving'; readonly url: string }
  | {
      readonly detail: string;
      readonly project: string;
      readonly status: 'not-serving';
      readonly url: string | undefined;
    }
  | { readonly detail: string; readonly project: string; readonly status: 'failed'; readonly step: string };

/** What `takeEffect` takes: the runner of `vercel`, and a wait between reads of the production deployment. */
export interface TakeEffectOptions {
  readonly runCli: RunConsumerCli;
  readonly sleep: (milliseconds: number) => Promise<void>;
}

// region | Helpers

/** How long one `vercel redeploy` may run, which includes the build. */
const REDEPLOY_TIMEOUT_MILLISECONDS = 15 * 60 * 1000;

/**
 * The waits between reads of the production deployment after a redeploy, since Vercel assigns its domains shortly
 * after the build.
 */
const SERVING_WAITS_MILLISECONDS = [1000, 2000, 4000, 8000, 8000];

/** Describes a run of `vercel` that did not exit 0 by the last line of its stderr, or returns `undefined`. */
function describeRun(result: ConsumerCliResult): string | undefined {
  if (result.kind === 'missing') return 'vercel is not on PATH; install the Vercel CLI';
  if (result.kind === 'failed') return `vercel ${result.detail}`;
  if (result.status === 0) return undefined;

  const line = result.stderr
    .split('\n')
    .map((text) => text.trim())
    .findLast((text) => text !== '');
  return line ?? `vercel exited ${result.status}`;
}

/**
 * Returns the URL of the deployment that serves the project's production domains, `undefined` when none is ready,
 * or why the read failed.
 */
function findProductionUrl(
  team: string,
  project: string,
  runCli: RunConsumerCli,
): { readonly failure: string } | { readonly url: string | undefined } {
  const result = runCli('vercel', ['api', `/v9/projects/${encodeURIComponent(project)}`, '--raw', '--scope', team]);
  const failure = describeRun(result);
  if (failure !== undefined) return { failure };

  const data = result.kind === 'ran' ? parseJson(result.stdout) : undefined;
  if (!isRecord(data)) return { failure: 'vercel api returned output of an unexpected shape' };
  const targets = data['targets'];
  const production = isRecord(targets) ? targets['production'] : undefined;
  if (!isRecord(production) || production['readyState'] !== 'READY' || typeof production['url'] !== 'string') {
    return { url: undefined };
  }

  return { url: `https://${production['url']}` };
}

/** Returns each distinct Vercel project among the addresses, in the order of their first address. */
function listVercelProjects(addresses: readonly string[]): Array<{ project: string; team: string }> {
  const projects = new Map<string, { project: string; team: string }>();
  for (const address of addresses) {
    const consumer = parseConsumerAddress(address);
    if (consumer.type !== 'vercel') continue;

    projects.set(`${consumer.owner}/${consumer.container}`, { project: consumer.container, team: consumer.owner });
  }

  return projects.values().toArray();
}

/** Parses JSON, returning `undefined` for text that is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * Redeploys one project's production deployment and waits until the redeployed deployment serves production. A
 * project under an instant rollback keeps serving the rolled-back deployment, which this reports as `not-serving`.
 */
async function redeployProject(
  team: string,
  project: string,
  { runCli, sleep }: TakeEffectOptions,
): Promise<DeploymentOutcome> {
  const name = `${team}/${project}`;
  const before = findProductionUrl(team, project, runCli);
  if ('failure' in before) return { detail: before.failure, project: name, status: 'failed', step: 'find-production' };
  if (before.url === undefined) {
    return {
      detail: 'the project does not have a ready production deployment',
      project: name,
      status: 'failed',
      step: 'find-production',
    };
  }

  const redeployed = runCli('vercel', ['redeploy', before.url, '--scope', team], {
    timeoutMilliseconds: REDEPLOY_TIMEOUT_MILLISECONDS,
  });
  const failure = describeRun(redeployed);
  if (failure !== undefined) return { detail: failure, project: name, status: 'failed', step: 'redeploy' };
  const url =
    redeployed.kind === 'ran'
      ? redeployed.stdout
          .split('\n')
          .map((line) => line.trim())
          .findLast((line) => line.startsWith('https://'))
      : undefined;

  const waits = url === undefined ? [] : [0, ...SERVING_WAITS_MILLISECONDS];
  for (const wait of waits) {
    if (wait > 0) await sleep(wait);
    const serving = findProductionUrl(team, project, runCli);
    if ('url' in serving && serving.url === url && url !== undefined) return { project: name, status: 'serving', url };
  }

  return {
    detail:
      url === undefined
        ? 'vercel redeploy did not print the new deployment, so whether it serves production is unknown'
        : 'the redeployed deployment does not serve production, which a rollback causes; promote it with vercel promote',
    project: name,
    status: 'not-serving',
    url,
  };
}

// endregion | Helpers
