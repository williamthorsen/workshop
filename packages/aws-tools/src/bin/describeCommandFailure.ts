import type { AwsFailure } from '../clients/aws/createAwsClient.ts';
import type { VercelFailure } from '../clients/vercel/createVercelClient.ts';

/** Describes a failed `aws` call as the action that it could not take, naming the fix for an expired login. */
export function describeAwsFailure(action: string, failure: AwsFailure, profile: string): string {
  if (failure.kind === 'missing') return `could not ${action}: aws is not on PATH; install the AWS CLI v2`;

  const fix = failure.isLoginFailure ? `; run aws sso login --profile ${profile}, then run the command again` : '';
  return `could not ${action}: ${failure.detail}${fix}`;
}

/** Describes a failed `vercel` call as the action that it could not take. */
export function describeVercelFailure(action: string, failure: VercelFailure): string {
  const detail = failure.kind === 'missing' ? 'vercel is not on PATH; install the Vercel CLI' : failure.detail;
  return `could not ${action}: ${detail}`;
}
