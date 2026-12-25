import { describeAwsFailure } from '../clients/aws/describeAwsFailure.ts';
import {
  type CompletedStep,
  PROJECT_TAG,
  type ProvisionOutcome,
  type ReadyProvisionPlan,
  type StepName,
} from './provisionSender.ts';

/**
 * Runs the planned steps in order, reporting each through `onStep` once it completes: creates or tags the user,
 * then puts the policy. A failure stops the run, and the result names the steps that completed.
 *
 * @internal
 */
export function applyProvisionSender(
  plan: ReadyProvisionPlan,
  onStep: (step: CompletedStep) => void,
): ProvisionOutcome {
  const { aws, issue, options, policy } = plan;
  const { profile, project, user } = options;
  const steps: StepName[] = [];

  function complete(name: StepName, message: string): void {
    steps.push(name);
    onStep({ message, name });
  }
  function fail(reason: string): ProvisionOutcome {
    return { kind: 'failed', result: { issue, project, reason, steps, user } };
  }

  if (!plan.userExists) {
    const outcome = aws.createUser(user, { [PROJECT_TAG]: project });
    if (outcome.kind !== 'ok') return fail(describeAwsFailure('create the user', outcome, profile));
    complete('create-user', `created user ${user}, tagged ${PROJECT_TAG}=${project}`);
  } else if (plan.needsTag) {
    const outcome = aws.tagUser(user, { [PROJECT_TAG]: project });
    if (outcome.kind !== 'ok') return fail(describeAwsFailure('tag the user', outcome, profile));
    complete('tag-user', `tagged user ${user} with ${PROJECT_TAG}=${project}`);
  }

  if (plan.policyNeedsPut) {
    const outcome = aws.putUserPolicy(user, policy.name, policy.document);
    if (outcome.kind !== 'ok') return fail(describeAwsFailure('put the policy', outcome, profile));
    complete('put-policy', `put policy ${policy.name}: SendEmail on ${options.identity} from ${options.from}`);
  }

  return { kind: 'done', result: { issue, project, reason: null, steps, user } };
}
