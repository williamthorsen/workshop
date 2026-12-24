import type { IssuerRoute } from './issuerRoute.ts';
import { createVercelRoute } from './vercelRoute.ts';
import { createVercelTokenApi } from './vercelTokens.ts';

/** Creates the route of every issuer whose API creates a secret's successor without a person. */
export function createIssuerRoutes({
  fetch,
  vercelApiUrl,
}: {
  readonly fetch: typeof globalThis.fetch;
  readonly vercelApiUrl: string;
}): IssuerRoute[] {
  return [createVercelRoute({ api: createVercelTokenApi({ baseUrl: vercelApiUrl, fetch }) })];
}
