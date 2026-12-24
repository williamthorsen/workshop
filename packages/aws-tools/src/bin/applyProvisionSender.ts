import type { AccessKey } from '../clients/aws/createAwsClient.ts';
import { describeAwsFailure } from '../clients/aws/describeAwsFailure.ts';
import { describeVercelFailure } from '../clients/vercel/describeVercelFailure.ts';
import type { PendingKey } from '../ses/createPendingKeyStore.ts';
import { proveSendingKey } from '../ses/proveSendingKey.ts';
import {
  type CompletedStep,
  KEY_ID_VARIABLE,
  PROJECT_TAG,
  type ProvisionOutcome,
  type ProvisionResult,
  type ProvisionSenderEffects,
  type ReadyProvisionPlan,
  SECRET_VARIABLE,
  type StepName,
} from './provisionSender.ts';
import { findStaleEntryProblem } from './variableLayout.ts';

// The waits between reads of the production deployment after a redeploy.
const SERVING_WAITS_MS = [1000, 2000, 4000, 8000, 8000];

/**
 * Runs the planned steps in order, reporting each through `onStep` once it completes. The previous key is deleted
 * only after both variables are set and production is redeployed; a failure before then leaves it in place.
 *
 * @internal
 */
export async function applyProvisionSender(
  plan: ReadyProvisionPlan,
  effects: ProvisionSenderEffects,
  onStep: (step: CompletedStep) => void,
): Promise<ProvisionOutcome> {
  const steps: StepName[] = [];
  const progress: RunProgress = { keyId: undefined, previousKeyDeleted: false, redeployedUrl: undefined };
  function buildResult(reason: string | undefined, pendingFile: string | undefined): ProvisionResult {
    return {
      keyId: progress.keyId ?? null,
      pendingFile: pendingFile ?? null,
      previousKeyDeleted: progress.previousKeyDeleted,
      previousKeyId: plan.previousKeyId ?? null,
      project: plan.options.project,
      reason: reason ?? null,
      redeployedUrl: progress.redeployedUrl ?? null,
      steps,
      user: plan.options.user,
    };
  }
  const context: StepContext = {
    complete(name, message) {
      steps.push(name);
      onStep({ message, name });
    },
    effects,
    fail: (reason, keepsPendingFile) => ({
      kind: 'failed',
      result: buildResult(reason, keepsPendingFile ? plan.pendingPath : undefined),
    }),
    plan,
    progress,
  };

  const prepared = prepareUser(context);
  if (prepared !== undefined) return prepared;

  const accessKey = obtainKey(context);
  if ('kind' in accessKey) return accessKey;

  const proved = await proveOrRevoke(context, accessKey);
  if (proved !== undefined) return proved;

  const set = setVariables(context, accessKey);
  if (set !== undefined) return set;

  const replaced = await replacePreviousKey(context);
  if (replaced !== undefined) return replaced;

  const { options, pendingPath } = plan;
  const removed = effects.pendingKeys.delete(options.profile, options.user);
  if (removed.kind === 'failed') return context.fail(`could not delete ${pendingPath}: ${removed.detail}`, true);
  context.complete('delete-pending-file', `deleted ${pendingPath}`);

  return { kind: 'done', result: buildResult(undefined, undefined) };
}

// region | Helpers

/** What each phase of a run reads, and how it reports a completed step or a failure. */
interface StepContext {
  readonly complete: (name: StepName, message: string) => void;
  readonly effects: ProvisionSenderEffects;
  readonly fail: (reason: string, keepsPendingFile: boolean) => ProvisionOutcome;
  readonly plan: ReadyProvisionPlan;
  readonly progress: RunProgress;
}

/** What a run has done so far that its result reports. */
interface RunProgress {
  keyId: string | undefined;
  previousKeyDeleted: boolean;
  redeployedUrl: string | undefined;
}

/** Creates a key and saves it to the pending file, or resumes the pending key; returns the key or the failure. */
function obtainKey({ complete, effects, fail, plan, progress }: StepContext): AccessKey | ProvisionOutcome {
  const { aws, options, pendingPath } = plan;
  const { profile, user } = options;
  if (plan.pending !== undefined) {
    const { accessKeyId, secretAccessKey } = plan.pending;
    progress.keyId = accessKeyId;
    complete('resume-key', `resumed key ${accessKeyId} from ${pendingPath}`);
    return { accessKeyId, secretAccessKey };
  }

  const created = aws.createAccessKey(user);
  if (created.kind !== 'ok') return fail(describeAwsFailure('create a key', created, profile), false);
  const { accessKey } = created;
  progress.keyId = accessKey.accessKeyId;

  const saved = effects.pendingKeys.write(profile, user, toPendingKey(plan, accessKey));
  if (saved.kind === 'failed') {
    const deleted = aws.deleteAccessKey(user, accessKey.accessKeyId);
    const cleanup =
      deleted.kind === 'ok'
        ? `deleted key ${accessKey.accessKeyId}`
        : `could not delete key ${accessKey.accessKeyId}; delete it with aws iam delete-access-key`;
    return fail(`could not save the new key to ${pendingPath}: ${saved.detail}; ${cleanup}`, false);
  }
  complete('create-key', `created key ${accessKey.accessKeyId} and saved it to ${pendingPath}`);
  return accessKey;
}

/** Discards a stale pending file, creates or tags the user, and puts the policy, as the plan requires. */
function prepareUser({ complete, effects, fail, plan }: StepContext): ProvisionOutcome | undefined {
  const { aws, options, pendingPath, policy } = plan;
  const { profile, project, user } = options;

  if (plan.stalePendingKeyId !== undefined) {
    const outcome = effects.pendingKeys.delete(profile, user);
    if (outcome.kind === 'failed') return fail(`could not delete ${pendingPath}: ${outcome.detail}`, false);
    complete(
      'discard-pending-file',
      `discarded the pending file of key ${plan.stalePendingKeyId}, which IAM no longer has`,
    );
  }

  if (!plan.userExists) {
    const outcome = aws.createUser(user, { [PROJECT_TAG]: project });
    if (outcome.kind !== 'ok') return fail(describeAwsFailure('create the user', outcome, profile), false);
    complete('create-user', `created user ${user}, tagged ${PROJECT_TAG}=${project}`);
  } else if (plan.needsTag) {
    const outcome = aws.tagUser(user, { [PROJECT_TAG]: project });
    if (outcome.kind !== 'ok') return fail(describeAwsFailure('tag the user', outcome, profile), false);
    complete('tag-user', `tagged user ${user} with ${PROJECT_TAG}=${project}`);
  }

  if (plan.policyNeedsPut) {
    const outcome = aws.putUserPolicy(user, policy.name, policy.document);
    if (outcome.kind !== 'ok') return fail(describeAwsFailure('put the policy', outcome, profile), false);
    complete('put-policy', `put policy ${policy.name}: SendEmail on ${options.identity} from ${options.from}`);
  }

  return undefined;
}

/**
 * Proves the key; when the proof fails, deletes the key and the pending file, so that a failed proof changes
 * nothing that the app reads.
 */
async function proveOrRevoke(
  { complete, effects, fail, plan }: StepContext,
  accessKey: AccessKey,
): Promise<ProvisionOutcome | undefined> {
  const { aws, options, pendingPath } = plan;
  const { accessKeyId } = accessKey;
  const proof = await proveSendingKey(aws, accessKey, options, effects.sleep);
  if (proof.kind === 'proved') {
    complete(
      'prove-key',
      `proved key ${accessKeyId}: a send from ${options.from} was accepted, ` +
        `and one from ${proof.otherFrom} was refused`,
    );
    return undefined;
  }

  const deleted = aws.deleteAccessKey(options.user, accessKeyId);
  if (deleted.kind !== 'ok') {
    return fail(`${proof.reason}; ${describeAwsFailure(`delete key ${accessKeyId}`, deleted, options.profile)}`, true);
  }
  const removed = effects.pendingKeys.delete(options.profile, options.user);
  const suffix = removed.kind === 'ok' ? '' : `; could not delete ${pendingPath}: ${removed.detail}`;
  return fail(`${proof.reason}; deleted key ${accessKeyId}, and changed nothing in Vercel${suffix}`, false);
}

/**
 * Redeploys production, confirms that the new deployment serves production, and then deletes the previous key,
 * when the user had one. A failure keeps the pending file.
 */
async function replacePreviousKey({
  complete,
  effects,
  fail,
  plan,
  progress,
}: StepContext): Promise<ProvisionOutcome | undefined> {
  const { aws, options, previousKeyId, productionUrl, vercel } = plan;
  if (previousKeyId === undefined || productionUrl === undefined) return undefined;

  const redeployed = vercel.redeploy(productionUrl);
  if (redeployed.kind !== 'ok') return fail(describeVercelFailure(`redeploy ${productionUrl}`, redeployed), true);
  progress.redeployedUrl = redeployed.url;
  complete(
    'redeploy',
    `redeployed ${productionUrl} to production${redeployed.url === undefined ? '' : ` as ${redeployed.url}`}`,
  );

  // A project under an instant rollback keeps serving the rolled-back deployment, which may still use the previous key.
  const isServing = redeployed.url !== undefined && (await waitUntilServing(plan, redeployed.url, effects.sleep));
  if (!isServing) {
    return fail(
      `the redeployed deployment does not serve ${options.project}'s production domains, so the serving deployment ` +
        `may still use previous key ${previousKeyId}; if the project is rolled back, promote the new deployment ` +
        'with vercel promote, then run the command again',
      true,
    );
  }

  const deleted = aws.deleteAccessKey(options.user, previousKeyId);
  if (deleted.kind !== 'ok') {
    return fail(describeAwsFailure(`delete previous key ${previousKeyId}`, deleted, options.profile), true);
  }
  progress.previousKeyDeleted = true;
  complete('delete-previous-key', `deleted previous key ${previousKeyId}`);
  return undefined;
}

/**
 * Sets the key's ID and secret in the project for Production and Preview, then lists each variable's entries to
 * confirm that one entry for both environments holds the value that the run wrote.
 */
function setVariables({ complete, fail, plan }: StepContext, accessKey: AccessKey): ProvisionOutcome | undefined {
  const { project, scope } = plan.options;
  const variables = [
    [KEY_ID_VARIABLE, accessKey.accessKeyId],
    [SECRET_VARIABLE, accessKey.secretAccessKey],
  ] as const;
  for (const [name, value] of variables) {
    const outcome = plan.vercel.setSensitiveVariable({ name, project, value });
    if (outcome.kind !== 'ok') return fail(describeVercelFailure(`set ${name} in ${project}`, outcome), true);

    const listed = plan.vercel.listVariableEntries(project, name);
    if (listed.kind !== 'ok') return fail(describeVercelFailure(`list the entries of ${name}`, listed), true);
    const problem = findStaleEntryProblem(listed.entries, plan.variableUpdatedAt[name], { name, project, scope });
    if (problem !== undefined) return fail(problem, true);
  }
  complete('set-variables', `set ${KEY_ID_VARIABLE} and ${SECRET_VARIABLE} in ${project} for Production and Preview`);
  return undefined;
}

/** Returns the pending record of a new key. */
function toPendingKey({ options }: ReadyProvisionPlan, accessKey: AccessKey): PendingKey {
  const { from, identity, project, region, scope } = options;
  return { ...accessKey, from, identity, project, region, scope };
}

/**
 * Reports whether the project record names `url` as the production deployment, reading it again after each wait,
 * because Vercel assigns the production domains shortly after the deployment becomes ready.
 */
async function waitUntilServing(
  { options, vercel }: ReadyProvisionPlan,
  url: string,
  sleep: (ms: number) => Promise<void>,
): Promise<boolean> {
  for (const wait of [0, ...SERVING_WAITS_MS]) {
    if (wait > 0) await sleep(wait);
    const serving = vercel.findProductionDeployment(options.project);
    if (serving.kind === 'found' && serving.url === url) return true;
  }
  return false;
}

// endregion | Helpers
