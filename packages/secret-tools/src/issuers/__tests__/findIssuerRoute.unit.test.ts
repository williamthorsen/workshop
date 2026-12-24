import { describe, expect, it } from 'vitest';

import { findIssuerRoute } from '../findIssuerRoute.ts';
import type { IssuerRoute } from '../issuerRoute.ts';

const ROUTES = [{ name: 'Vercel' }, { name: 'AWS SES' }].map(buildRoute);

describe(findIssuerRoute, () => {
  it.each(['Vercel', 'vercel', ' VERCEL '])('finds the Vercel route for %j', (issuer) => {
    expect(findIssuerRoute(ROUTES, issuer)?.name).toBe('Vercel');
  });

  it('finds a route whose name has several words', () => {
    expect(findIssuerRoute(ROUTES, 'aws ses')?.name).toBe('AWS SES');
  });

  it.each([undefined, '', 'Atlassian', 'Vercel Inc.'])('finds no route for %j', (issuer) => {
    expect(findIssuerRoute(ROUTES, issuer)).toBeUndefined();
  });
});

// region | Helpers

/** Builds a route whose steps are never called. */
function buildRoute({ name }: { readonly name: string }): IssuerRoute {
  const unused = () => Promise.reject(new Error('not called'));

  return { create: unused, deleteSuccessor: unused, describePending: unused, name, plan: unused, revoke: unused };
}

// endregion | Helpers
