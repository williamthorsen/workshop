import type { IssuerRoute, RouteContext, RouteFailure, Successor } from '../issuers/issuerRoute.ts';
import { EXIT_BACKEND, EXIT_NO_RESULT } from './reportFailures.ts';

/**
 * Deletes a value that a route created and that a failed store or proof leaves unused, returning what happened, for
 * the reason of the failure that required it. `noun` names the value, such as `token`.
 */
export async function deleteSuccessor(
  route: IssuerRoute,
  successor: Successor,
  context: RouteContext,
  noun: string,
): Promise<string> {
  const deleted = await route.deleteSuccessor(successor, context);

  return deleted.ok
    ? `deleted the new ${noun} ${successor.id}`
    : `the new ${noun} ${successor.id} could not be deleted (${deleted.failure.reason}); delete it in ${route.name}`;
}

/** Returns the exit code for a failure of a route: 3 when the issuer cannot serve the request, else 1. */
export function exitCodeFor(failure: RouteFailure): number {
  return failure.kind === 'backend' ? EXIT_BACKEND : EXIT_NO_RESULT;
}
