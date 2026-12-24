import type { ConsumerPushOutcome } from '../consumers/pushToConsumer.ts';
import type { DeploymentOutcome } from '../consumers/takeEffect.ts';
import { PROGRAM_NAME } from './reportFailures.ts';

/** Formats an item's title, `<service>` or `<service>:<account>`, as the arguments that name the secret. */
export function formatSecretArguments(secret: string): string {
  const colon = secret.indexOf(':');

  return colon === -1 ? secret : `${secret.slice(0, colon)} --account ${secret.slice(colon + 1)}`;
}

/** Renders a rotation as one JSON document, with `null` for each field that the rotation did not reach. */
export function renderRotateJson(report: RotateReport): string {
  const document = {
    secret: report.secret,
    dryRun: report.dryRun,
    resumed: report.resumed,
    issuer: report.issuer,
    creatingSecret: report.creatingSecret,
    newToken: report.newToken,
    stored: report.stored,
    proof: report.proof,
    consumers: report.consumers.map((outcome) => ({
      address: outcome.address,
      status: outcome.status,
      pushedAt: outcome.status === 'pushed' ? outcome.pushedAt : null,
      detail: outcome.status === 'failed' ? outcome.detail : null,
    })),
    deployments: report.deployments.map((outcome) => ({
      project: outcome.project,
      status: outcome.status,
      url: outcome.status === 'failed' ? null : (outcome.url ?? null),
      detail: outcome.status === 'serving' ? null : outcome.detail,
    })),
    pendingRevocation: report.pendingRevocation,
    failure: report.failure,
  };

  return `${JSON.stringify(document, undefined, 2)}\n`;
}

/**
 * Renders a rotation as one line per step that it reached, then a closing line: the step at which it stopped, or
 * the old token that is ready to revoke.
 */
export function renderRotateText(report: RotateReport): string {
  const lines: string[] = [];
  const verb = report.dryRun ? 'would push' : 'pushed';

  if (report.resumed) {
    const resuming = report.dryRun ? 'would resume' : 'resuming';
    lines.push(`${resuming} with the stored value of ${report.secret}; behind: ${report.behind.join(', ')}`);
  }

  if (report.newToken !== null) {
    const expiry = report.newToken.expiresOn === null ? 'without an expiry' : `expiring ${report.newToken.expiresOn}`;
    lines.push(`created token ${report.newToken.id} with ${report.creatingSecret}, ${expiry}`);
  }
  if (report.stored) lines.push(`stored ${report.secret}`);
  if (report.proof === 'proved') lines.push(report.resumed ? 'proved the stored value' : 'proved the new token');
  for (const outcome of report.consumers) {
    lines.push(
      outcome.status === 'failed' ? `failed ${outcome.address}: ${outcome.detail}` : `${verb} ${outcome.address}`,
    );
  }
  for (const outcome of report.deployments) lines.push(describeDeployment(outcome));
  lines.push(describeClosing(report));

  return `${lines.join('\n')}\n`;
}

/** What a rotation did, as the renderers read it. Neither token's value is part of it. */
export interface RotateReport {
  /** The consumers that were behind the stored value, which make the run a resume. */
  readonly behind: readonly string[];
  readonly consumers: readonly ConsumerPushOutcome[];
  /** The item's title of the secret whose token authenticated the creation. */
  readonly creatingSecret: string;
  readonly deployments: readonly DeploymentOutcome[];
  readonly dryRun: boolean;
  readonly failure: { readonly reason: string; readonly step: string } | null;
  readonly issuer: string;
  readonly newToken: { readonly expiresOn: string | null; readonly id: string } | null;
  /** The issuer's ID of the old token, once the rotation has identified it. */
  readonly pendingRevocation: string | null;
  /** Whether the route proved the successor, or `null` when it did not reach a proof or does not have one. */
  readonly proof: 'failed' | 'proved' | null;
  /** Whether the run resumed with the stored value rather than create a successor. */
  readonly resumed: boolean;
  readonly secret: string;
  readonly stored: boolean;
}

// region | Helpers

/** Describes how the rotation ended. */
function describeClosing(report: RotateReport): string {
  const { dryRun, failure, pendingRevocation, resumed, secret } = report;
  if (failure !== null) return `rotation stopped at ${failure.step}: ${failure.reason}${describeKept(report)}`;
  if (dryRun)
    return resumed ? `would resume ${secret}` : `would rotate ${secret}, replacing token ${pendingRevocation ?? ''}`;
  if (pendingRevocation === null) return `every consumer of ${secret} has the stored value`;

  return `token ${pendingRevocation} is ready to revoke once nothing uses it; revoke it with ${PROGRAM_NAME} revoke ${formatSecretArguments(secret)} --confirm ${pendingRevocation}`;
}

/** Describes one project's redeploy. */
function describeDeployment(outcome: DeploymentOutcome): string {
  if (outcome.status === 'serving') return `redeployed ${outcome.project}, serving ${outcome.url}`;
  if (outcome.status === 'not-serving') return `redeployed ${outcome.project}, not serving: ${outcome.detail}`;

  return `failed to redeploy ${outcome.project} at ${outcome.step}: ${outcome.detail}`;
}

/** Describes what a failed run left as it was, as a suffix of its closing line. */
function describeKept({ proof, resumed, secret, stored }: RotateReport): string {
  if (!resumed) return stored ? '' : `; ${secret} keeps its old value`;

  return proof === 'failed' ? `; ${secret} and its consumers are unchanged` : '';
}

// endregion | Helpers
