import type { IssueCall } from './buildIssueCall.ts';
import {
  type CompletedStep,
  listPlannedSteps,
  PROJECT_TAG,
  type ProvisionOutcome,
  type ProvisionPlan,
  type ReadyProvisionPlan,
  type StepName,
} from './provisionSender.ts';

const PREFIX = 'thor-aws ses provision-sender';

/** The text that a command writes to each stream, and the exit code with which it ends. */
export interface RenderedOutput {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

/**
 * Renders what a dry run would do, one line per step, followed by the note that nothing changed and the
 * `thor-secret issue` command that follows the run.
 */
export function renderDryRun(plan: ReadyProvisionPlan, json: boolean): RenderedOutput {
  const steps = listPlannedSteps(plan);
  const { issue, options, policy, userExists } = plan;
  const lines = [
    ...(userExists && !plan.policyNeedsPut ? [`policy ${policy.name} is current`] : []),
    ...steps.map((step) => `would ${describePlannedStep(step, plan)}`),
    'dry run: changed nothing',
  ];
  const stdout = json
    ? toJson({ dryRun: true, issue, plannedSteps: steps, project: options.project, user: options.user })
    : '';

  return { exitCode: 0, stderr: `${toLines(lines)}${renderNext(issue)}`, stdout };
}

/**
 * Renders the closing line of a run and the `thor-secret issue` command that follows it, or the run's failure,
 * and under `json` the result on stdout.
 */
export function renderOutcome(outcome: ProvisionOutcome, json: boolean): RenderedOutput {
  const { result } = outcome;
  const stdout = json ? toJson(result) : '';
  if (outcome.kind === 'failed') {
    return { exitCode: 1, stderr: toLines([result.reason ?? 'the run failed']), stdout };
  }

  const closing =
    result.steps.length === 0 ? `user ${result.user} is already provisioned` : `provisioned user ${result.user}`;
  return { exitCode: 0, stderr: `${toLines([closing])}${renderNext(result.issue)}`, stdout };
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
  const { options, policy } = plan;
  switch (step) {
    case 'create-user':
      return `create user ${options.user}, tagged ${PROJECT_TAG}=${options.project}`;
    case 'put-policy':
      return `put policy ${policy.name}: SendEmail on ${options.identity} from ${options.from}`;
    case 'tag-user':
      return `tag user ${options.user} with ${PROJECT_TAG}=${options.project}`;
  }
}

/** Returns an argument as the shell reads it: bare when it is plain, and double-quoted otherwise. */
function quoteArgument(argument: string): string {
  if (/^[\w@.:/=-]+$/.test(argument)) return argument;
  return `"${argument.replaceAll(/["$\\`]/g, String.raw`\$&`)}"`;
}

/** Renders the line that introduces the `thor-secret issue` command, then the command alone on its own line. */
function renderNext(issue: IssueCall): string {
  const settings = Object.entries(issue.settings).flatMap(([name, value]) => [
    '--setting',
    quoteArgument(`${name}=${value}`),
  ]);
  const command = ['thor-secret', 'issue', quoteArgument(issue.secret), '--issuer', quoteArgument(issue.issuer)];
  return `${toLines(["next: issue the sender's first key with"])}${[...command, ...settings].join(' ')}\n`;
}

/** Serializes a value as indented JSON followed by a newline. */
function toJson(value: unknown): string {
  return `${JSON.stringify(value, undefined, 2)}\n`;
}

/** Joins lines, each prefixed with the command's name and ended with a newline. */
function toLines(lines: readonly string[]): string {
  return lines.map((line) => `${PREFIX}: ${line}\n`).join('');
}

// endregion | Helpers
