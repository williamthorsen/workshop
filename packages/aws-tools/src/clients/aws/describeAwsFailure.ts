import type { AwsFailure } from './createAwsClient.ts';

/** Describes a failed `aws` call as the action that it could not take, naming the fix for an expired login. */
export function describeAwsFailure(action: string, failure: AwsFailure, profile: string): string {
  if (failure.kind === 'missing') return `could not ${action}: aws is not on PATH; install the AWS CLI v2`;

  const fix = failure.isLoginFailure ? `; run aws sso login --profile ${profile}, then run the command again` : '';
  return `could not ${action}: ${failure.detail}${fix}`;
}
