import type { VercelFailure } from './createVercelClient.ts';

/** Describes a failed `vercel` call as the action that it could not take. */
export function describeVercelFailure(action: string, failure: VercelFailure): string {
  const detail = failure.kind === 'missing' ? 'vercel is not on PATH; install the Vercel CLI' : failure.detail;
  return `could not ${action}: ${detail}`;
}
