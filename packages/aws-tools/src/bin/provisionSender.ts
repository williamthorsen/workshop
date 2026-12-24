import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import type { AwsClient, AwsFailure } from '../clients/aws/createAwsClient.ts';
import { describeAwsFailure } from '../clients/aws/describeAwsFailure.ts';
import type { VercelClient, VercelFailure } from '../clients/vercel/createVercelClient.ts';
import { describeVercelFailure } from '../clients/vercel/describeVercelFailure.ts';
import { arePoliciesEqual, buildSendPolicy, type SendPolicy } from '../ses/buildSendPolicy.ts';
import type { PendingKey, PendingKeyStore } from '../ses/createPendingKeyStore.ts';
import {
  type ProvisionOptions,
  type ProvisionSenderFlags,
  validateProvisionOptions,
} from './validateProvisionOptions.ts';
import { findLayoutProblem } from './variableLayout.ts';

/** The tag that names the Vercel project that an IAM user serves. */
export const PROJECT_TAG = 'vercel-project';

/** The Vercel variables that hold the key's ID and its secret. */
export const KEY_ID_VARIABLE = 'SES_ACCESS_KEY_ID';
export const SECRET_VARIABLE = 'SES_SECRET_ACCESS_KEY';

/** Returns the names of the steps that a ready plan runs, in order. */
export function listPlannedSteps(plan: ReadyProvisionPlan): StepName[] {
  return [
    ...(plan.stalePendingKeyId === undefined ? [] : ['discard-pending-file' as const]),
    ...(plan.userExists ? [] : ['create-user' as const]),
    ...(plan.needsTag ? ['tag-user' as const] : []),
    ...(plan.policyNeedsPut ? ['put-policy' as const] : []),
    plan.pending === undefined ? ('create-key' as const) : ('resume-key' as const),
    'prove-key',
    'set-variables',
    ...(plan.previousKeyId === undefined ? [] : ['redeploy' as const, 'delete-previous-key' as const]),
    'delete-pending-file',
  ];
}

/**
 * Checks the options and reads the state of the user, its keys, its policy, the pending file, and, when a previous
 * key will be replaced, the production deployment, then returns a refusal or the steps to run. A usage problem is
 * thrown as a `UsageError`. Nothing is written.
 *
 * @internal
 */
export function planProvisionSender(flags: ProvisionSenderFlags, effects: ProvisionSenderEffects): ProvisionPlan {
  const options = validateProvisionOptions(flags);
  const { profile, user } = options;
  const pendingPath = effects.pendingKeys.resolvePath(profile, user);

  const pendingRead = effects.pendingKeys.read(profile, user);
  if (pendingRead.kind === 'failed') return refuse(`could not read the pending key: ${pendingRead.detail}`);
  const pendingFound = pendingRead.kind === 'found' ? pendingRead.pending : undefined;

  const aws = effects.createAwsClient({ profile, region: options.region });
  const vercel = effects.createVercelClient({ scope: options.scope });

  const account = aws.getAccountId();
  if (account.kind !== 'ok') return refuseAws('read the account', account, profile);

  const state = readUserState(aws, options, pendingFound);
  if (state.kind === 'refused') return state;
  if (state.pending !== undefined) assertPendingMatches(state.pending, options, pendingPath);

  const policy = buildSendPolicy({ ...options, accountId: account.accountId });
  let policyNeedsPut = true;
  if (state.userExists) {
    const current = aws.getUserPolicy(user, policy.name);
    if (current.kind === 'missing' || current.kind === 'failed') return refuseAws('read the policy', current, profile);
    policyNeedsPut = current.kind === 'absent' || !arePoliciesEqual(current.document, policy.document);
  }

  const vercelState = readVercelState(vercel, options, state.previousKeyId);
  if (vercelState.kind === 'refused') return vercelState;

  return {
    ...state,
    aws,
    kind: 'ready',
    options,
    pendingPath,
    policy,
    policyNeedsPut,
    productionUrl: vercelState.productionUrl,
    stalePendingKeyId: pendingFound !== undefined && state.pending === undefined ? pendingFound.accessKeyId : undefined,
    variableUpdatedAt: vercelState.variableUpdatedAt,
    vercel,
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
  /** The new or resumed key, once the run has one. */
  readonly keyId: string | null;
  /** The pending file that the run keeps for a rerun to finish from. */
  readonly pendingFile: string | null;
  readonly previousKeyDeleted: boolean;
  readonly previousKeyId: string | null;
  readonly project: string;
  /** Why the run failed. */
  readonly reason: string | null;
  readonly redeployedUrl: string | null;
  /** The steps that completed, in order. */
  readonly steps: readonly StepName[];
  readonly user: string;
}

/** The effects that checking and running `provision-sender` need. */
export interface ProvisionSenderEffects {
  readonly createAwsClient: (options: { profile: string; region: string }) => AwsClient;
  readonly createVercelClient: (options: { scope: string | undefined }) => VercelClient;
  readonly pendingKeys: PendingKeyStore;
  readonly sleep: (ms: number) => Promise<void>;
}

/** A run that the checks allow, with the state that it starts from. */
export interface ReadyProvisionPlan extends UserState {
  readonly aws: AwsClient;
  readonly kind: 'ready';
  readonly options: ProvisionOptions;
  readonly pendingPath: string;
  readonly policy: SendPolicy;
  readonly policyNeedsPut: boolean;
  /** The production deployment to redeploy before the previous key is deleted. */
  readonly productionUrl: string | undefined;
  /** The key of a pending file that IAM no longer has, which the run discards. */
  readonly stalePendingKeyId: string | undefined;
  /** The update time of each variable's one entry before the run, when it has one. */
  readonly variableUpdatedAt: Readonly<Record<string, number | undefined>>;
  readonly vercel: VercelClient;
}

/** The name of a step, which the progress lines and `--json`'s `steps` use. */
export type StepName =
  | 'create-key'
  | 'create-user'
  | 'delete-pending-file'
  | 'delete-previous-key'
  | 'discard-pending-file'
  | 'prove-key'
  | 'put-policy'
  | 'redeploy'
  | 'resume-key'
  | 'set-variables'
  | 'tag-user';

/** The state of the IAM user that a run starts from. */
interface UserState {
  /** Whether an existing user lacks the project tag, which the run adds. */
  readonly needsTag: boolean;
  /** The pending key from which the run resumes. */
  readonly pending: PendingKey | undefined;
  readonly previousKeyId: string | undefined;
  readonly userExists: boolean;
}

// region | Helpers

/** Throws a `UsageError` when a pending key was created for settings other than this run's. */
function assertPendingMatches(pending: PendingKey, options: ProvisionOptions, pendingPath: string): void {
  const keys = ['from', 'identity', 'project', 'region', 'scope'] as const;
  const differing = keys.find((key) => pending[key] !== options[key]);
  if (differing === undefined) return;

  throw new UsageError(
    `${pendingPath} holds a key created with --${differing} ${pending[differing] ?? '(unset)'}, ` +
      `not ${options[differing] ?? '(unset)'}; run the command with the pending key's settings to finish it`,
  );
}

/**
 * Reads the user's tag and keys, refusing a user that serves another project or that already has two keys other
 * than the pending one. A pending key that IAM no longer has is left out of the state.
 */
function readUserState(
  aws: AwsClient,
  { profile, project, user }: ProvisionOptions,
  pendingFound: PendingKey | undefined,
): ProvisionRefusal | (UserState & { kind: 'read' }) {
  const userRead = aws.getUser(user);
  if (userRead.kind === 'missing' || userRead.kind === 'failed') return refuseAws('read the user', userRead, profile);
  if (userRead.kind === 'absent') {
    return { kind: 'read', needsTag: false, pending: undefined, previousKeyId: undefined, userExists: false };
  }

  const taggedProject = userRead.tags[PROJECT_TAG];
  if (taggedProject !== undefined && taggedProject !== project) {
    return refuse(
      `user ${user} is tagged ${PROJECT_TAG}=${taggedProject}, so it serves another project; ` +
        `give ${project} a user of its own`,
    );
  }

  const listed = aws.listAccessKeyIds(user);
  if (listed.kind !== 'ok') return refuseAws('list the keys', listed, profile);
  const pending =
    pendingFound !== undefined && listed.accessKeyIds.includes(pendingFound.accessKeyId) ? pendingFound : undefined;
  const otherKeyIds = listed.accessKeyIds.filter((id) => id !== pending?.accessKeyId);
  if (otherKeyIds.length >= 2) {
    return refuse(
      `user ${user} already has two keys (${otherKeyIds.join(', ')}), the most that IAM allows; ` +
        'delete the one that no app uses, then run the command again',
    );
  }

  return {
    kind: 'read',
    needsTag: taggedProject === undefined,
    pending,
    previousKeyId: otherKeyIds[0],
    userExists: true,
  };
}

/**
 * Reads the production deployment to redeploy, when a previous key will be replaced, and the entries of each
 * variable, refusing a project without a deployment or with entries that one write cannot replace.
 */
function readVercelState(
  vercel: VercelClient,
  { project, scope }: ProvisionOptions,
  previousKeyId: string | undefined,
):
  | ProvisionRefusal
  | { kind: 'read'; productionUrl: string | undefined; variableUpdatedAt: Record<string, number | undefined> } {
  const variableUpdatedAt: Record<string, number | undefined> = {};
  for (const name of [KEY_ID_VARIABLE, SECRET_VARIABLE]) {
    const listed = vercel.listVariableEntries(project, name);
    if (listed.kind !== 'ok') return refuseVercel(`list the entries of ${name}`, listed);
    const problem = findLayoutProblem(listed.entries, { name, project, scope });
    if (problem !== undefined) return refuse(problem);
    variableUpdatedAt[name] = listed.entries.find((entry) => entry.targets.includes('production'))?.updatedAt;
  }

  if (previousKeyId === undefined) return { kind: 'read', productionUrl: undefined, variableUpdatedAt };
  const deployment = vercel.findProductionDeployment(project);
  if (deployment.kind === 'absent') {
    return refuse(
      `${project} does not have a ready production deployment to redeploy, so previous key ` +
        `${previousKeyId} could still be in use; deploy the project, then run the command again`,
    );
  }
  if (deployment.kind !== 'found') return refuseVercel('find the production deployment', deployment);

  return { kind: 'read', productionUrl: deployment.url, variableUpdatedAt };
}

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

/** Returns the refusal for a failed `vercel` call: exit 127 when `vercel` is missing, and 1 otherwise. */
function refuseVercel(action: string, failure: VercelFailure): ProvisionRefusal {
  return {
    exitCode: failure.kind === 'missing' ? 127 : 1,
    kind: 'refused',
    reason: describeVercelFailure(action, failure),
  };
}

// endregion | Helpers
