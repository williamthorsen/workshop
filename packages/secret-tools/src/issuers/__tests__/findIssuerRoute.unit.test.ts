import { describe, expect, it } from 'vitest';

import { findIssuerRoute } from '../findIssuerRoute.ts';

describe(findIssuerRoute, () => {
  it.each(['Vercel', 'vercel', ' VERCEL '])('finds the Vercel route for %j', (issuer) => {
    expect(findIssuerRoute(issuer)).toStrictEqual({ id: 'vercel', name: 'Vercel' });
  });

  it.each([undefined, '', 'Atlassian', 'Vercel Inc.'])('finds no route for %j', (issuer) => {
    expect(findIssuerRoute(issuer)).toBeUndefined();
  });
});
