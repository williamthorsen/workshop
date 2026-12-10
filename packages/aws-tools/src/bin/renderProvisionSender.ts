import {
  type CompletedStep,
  KEY_ID_VARIABLE,
  listPlannedSteps,
  PROJECT_TAG,
  type ProvisionOutcome,
  type ProvisionPlan,
  type ReadyProvisionPlan,
  SECRET_VARIABLE,
  type StepName,
} from './provisionSender.ts';

const PREFIX = 'thor-aws ses provision-sender';

/** The text that a command writes to each stream, and the exit code with which it ends. */
export interface RenderedOutput {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

/** Renders what a dry run would do, one line per step, followed by the note that nothing changed. */
export function renderDryRun(plan: ReadyProvisionPlan, json: boolean): RenderedOutput {
  const steps = listPlannedSteps(plan);
  const { policy, userExists } = plan;
  const lines = [
    ...(userExists && !plan.policyNeedsPut ? [`policy ${policy.name} is current`] : []),
    ...steps.map((step) => `would ${describePlannedStep(step, plan)}`),
    'dry run: changed nothing',
  ];
  const stdout = json
    ? `${JSON.stringify(
        {
          dryRun: true,
          plannedSteps: steps,
          previousKeyId: plan.previousKeyId ?? null,
          project: plan.options.project,
          user: plan.options.user,
        },
        undefined,
        2,
      )}\n`
    : '';

  return { exitCode: 0, stderr: toLines(lines), stdout };
}

/** Renders the closing line of a run, or its failure, and under `json` the result on stdout. */
export function renderOutcome(outcome: ProvisionOutcome, json: boolean): RenderedOutput {
  const { result } = outcome;
  const stdout = json ? `${JSON.stringify(result, undefined, 2)}\n` : '';
  if (outcome.kind === 'failed') {
    const lines = [
      result.reason ?? 'the run failed',
      ...(result.pendingFile === null
        ? []
        : [`${result.pendingFile} keeps the new key; run the same command again to finish`]),
    ];
    return { exitCode: 1, stderr: toLines(lines), stdout };
  }

  const { keyId, previousKeyId, user } = result;
  const closing =
    previousKeyId === null
      ? `put key ${keyId ?? ''} in place for user ${user}, which had no previous key`
      : `replaced key ${previousKeyId} with key ${keyId ?? ''} for user ${user}`;
  return { exitCode: 0, stderr: toLines([closing]), stdout };
}

/** Renders the reason for refusing a run. */
export function renderRefusal(plan: Extract<ProvisionPlan, { kind: 'refused' }>): RenderedOutput {
  return { exitCode: plan.exitCode, stderr: toLines([plan.reason]), stdout: '' };
}

/** Renders the line that reports a completed step. */
export function renderStep(step: CompletedStep): string {
  return toLines([step.message]);
}

// region | Helpers

/** Describes a step that a dry run would take. */
function describePlannedStep(step: StepName, plan: ReadyProvisionPlan): string {
  const { options, pendingPath, policy } = plan;
  switch (step) {
    case 'create-key':
      return `create a key and save it to ${pendingPath}`;
    case 'create-user':
      return `create user ${options.user}, tagged ${PROJECT_TAG}=${options.project}`;
    case 'delete-pending-file':
      return `delete ${pendingPath}`;
    case 'delete-previous-key':
      return `delete previous key ${plan.previousKeyId ?? ''}`;
    case 'discard-pending-file':
      return `discard the pending file of key ${plan.stalePendingKeyId ?? ''}, which IAM no longer has`;
    case 'prove-key':
      return `prove the key with sends to SES's mailbox simulator from ${options.from} and from another address`;
    case 'put-policy':
      return `put policy ${policy.name}: SendEmail on ${options.identity} from ${options.from}`;
    case 'redeploy':
      return `redeploy ${plan.productionUrl ?? ''} to production`;
    case 'resume-key':
      return `resume key ${plan.pending?.accessKeyId ?? ''} from ${pendingPath}`;
    case 'set-variables':
      return `set ${KEY_ID_VARIABLE} and ${SECRET_VARIABLE} in ${options.project} for Production and Preview`;
    case 'tag-user':
      return `tag user ${options.user} with ${PROJECT_TAG}=${options.project}`;
  }
}

/** Joins lines, each prefixed with the command's name and ended with a newline. */
function toLines(lines: readonly string[]): string {
  return lines.map((line) => `${PREFIX}: ${line}\n`).join('');
}

// endregion | Helpers
