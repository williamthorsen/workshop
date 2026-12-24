import { createSesRoute } from '@williamthorsen/aws-tools';

import type { IssuerRoute } from './issuerRoute.ts';
import { createVercelRoute } from './vercelRoute.ts';
import { createVercelTokenApi } from './vercelTokens.ts';

/**
 * Creates the route of every issuer whose API creates a secret's successor without a person. The SES route runs
 * `aws` in `env`.
 */
export function createIssuerRoutes({
  env,
  fetch,
  vercelApiUrl,
}: {
  readonly env: NodeJS.ProcessEnv;
  readonly fetch: typeof globalThis.fetch;
  readonly vercelApiUrl: string;
}): IssuerRoute[] {
  return [createVercelRoute({ api: createVercelTokenApi({ baseUrl: vercelApiUrl, fetch }) }), createSesRoute({ env })];
}
