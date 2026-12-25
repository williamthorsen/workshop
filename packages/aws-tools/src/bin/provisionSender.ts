import type { AwsClient, AwsFailure } from '../clients/aws/createAwsClient.ts';
import { describeAwsFailure } from '../clients/aws/describeAwsFailure.ts';
import { arePoliciesEqual, buildSendPolicy, type SendPolicy } from '../ses/buildSendPolicy.ts';
import { buildIssueCall, type IssueCall } from './buildIssueCall.ts';
import {
  type ProvisionOptions,
  type ProvisionSenderFlags,
  validateProvisionOptions,
} from './validateProvisionOptions.ts';

/** The tag that names the Vercel project that an IAM user serves. */
export const PROJECT_TAG = 'vercel-project';

/** Returns the names of the steps that a ready plan runs, in order. */
export function listPlannedSteps(plan: ReadyProvisionPlan): StepName[] {
  return [
    ...(plan.userExists ? [] : ['create-user' as const]),
    ...(plan.needsTag ? ['tag-user' as const] : []),
    ...(plan.policyNeedsPut ? ['put-policy' as const] : []),
  ];
}

/**
 * Checks the options and reads the state of the user and its policy, then returns a refusal or the steps to run,
 * with the `thor-secret issue` call that follows them. A usage problem is thrown as a `UsageError`. Nothing is
 * written.
 *
 * @internal
 */
export function planProvisionSender(flags: ProvisionSenderFlags, effects: ProvisionSenderEffects): ProvisionPlan {
  const options = validateProvisionOptions(flags);
  const { profile, project, user } = options;
  const aws = effects.createAwsClient({ profile, region: options.region });

  const account = aws.getAccountId();
  if (account.kind !== 'ok') return refuseAws('read the account', account, profile);

  const userRead = aws.getUser(user);
  if (userRead.kind === 'missing' || userRead.kind === 'failed') return refuseAws('read the user', userRead, profile);
  const userExists = userRead.kind === 'found';
  const taggedProject = userExists ? userRead.tags[PROJECT_TAG] : undefined;
  if (taggedProject !== undefined && taggedProject !== project) {
    return refuse(
      `user ${user} is tagged ${PROJECT_TAG}=${taggedProject}, so it serves another project; ` +
        `give ${project} a user of its own`,
    );
  }

  const policy = buildSendPolicy({ ...options, accountId: account.accountId });
  let policyNeedsPut = true;
  if (userExists) {
    const current = aws.getUserPolicy(user, policy.name);
    if (current.kind === 'missing' || current.kind === 'failed') return refuseAws('read the policy', current, profile);
    policyNeedsPut = current.kind === 'absent' || !arePoliciesEqual(current.document, policy.document);
  }

  return {
    aws,
    issue: buildIssueCall(options),
    kind: 'ready',
    needsTag: userExists && taggedProject === undefined,
    options,
    policy,
    policyNeedsPut,
    userExists,
  };
}

/** A step that completed, and the line that reports it. */
export interface CompletedStep {
  readonly message: string;
  readonly name: StepName;
}

/** Whether a run finished every step, and its result. */
export interface ProvisionOutcome {
  readonly kind: 'done' | 'failed';
  readonly result: ProvisionResult;
}

/** What checking a run found: a reason to refuse it, or the steps to run. */
export type ProvisionPlan = ProvisionRefusal | ReadyProvisionPlan;

/** A reason to refuse a run, and the code with which the refused run exits. */
export interface ProvisionRefusal {
  readonly exitCode: number;
  readonly kind: 'refused';
  readonly reason: string;
}

/** The result of a run, which `--json` prints. Its fields are part of the command's interface. */
export interface ProvisionResult {
  /** The `thor-secret issue` call that issues the sender's first key. */
  readonly issue: IssueCall;
  readonly project: string;
  /** Why the run failed. */
  readonly reason: string | null;
  /** The steps that completed, in order. */
  readonly steps: readonly StepName[];
  readonly user: string;
}

/** The effects that checking and running `provision-sender` need. */
export interface ProvisionSenderEffects {
  readonly createAwsClient: (options: { profile: string; region: string }) => AwsClient;
}

/** A run that the checks allow, with the state that it starts from. */
export interface ReadyProvisionPlan {
  readonly aws: AwsClient;
  readonly issue: IssueCall;
  readonly kind: 'ready';
  /** Whether an existing user lacks the project tag, which the run adds. */
  readonly needsTag: boolean;
  readonly options: ProvisionOptions;
  readonly policy: SendPolicy;
  readonly policyNeedsPut: boolean;
  readonly userExists: boolean;
}

/** The name of a step, which the progress lines and `--json`'s `steps` use. */
export type StepName = 'create-user' | 'put-policy' | 'tag-user';

// region | Helpers

/** Returns a refusal that exits 1. */
function refuse(reason: string): ProvisionRefusal {
  return { exitCode: 1, kind: 'refused', reason };
}

/** Returns the refusal for a failed `aws` call: exit 127 when `aws` is missing, and 1 otherwise. */
function refuseAws(action: string, failure: AwsFailure, profile: string): ProvisionRefusal {
  return {
    exitCode: failure.kind === 'missing' ? 127 : 1,
    kind: 'refused',
    reason: describeAwsFailure(action, failure, profile),
  };
}

// endregion | Helpers
