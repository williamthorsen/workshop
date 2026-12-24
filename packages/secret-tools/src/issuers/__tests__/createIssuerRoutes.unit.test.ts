import { describe, expect, it } from 'vitest';

import { createIssuerRoutes } from '../createIssuerRoutes.ts';
import { findIssuerRoute } from '../findIssuerRoute.ts';

describe(createIssuerRoutes, () => {
  it('registers the Vercel and AWS SES routes', () => {
    const routes = createIssuerRoutes({
      env: {},
      fetch: () => Promise.reject(new Error('not called')),
      vercelApiUrl: 'https://api.vercel.example',
    });

    expect(routes.map((route) => route.name)).toStrictEqual(['Vercel', 'AWS SES']);
    expect(findIssuerRoute(routes, 'AWS SES')?.prove).toBeTypeOf('function');
  });

  it("stops an SES item without its settings at the route's first step, before running aws", async () => {
    const route = findIssuerRoute(
      createIssuerRoutes({ env: {}, fetch: () => Promise.reject(new Error('not called')), vercelApiUrl: '' }),
      'AWS SES',
    );

    await expect(
      route?.plan({
        creatingValue: 'unused',
        effects: { now: () => new Date(), sleep: () => Promise.resolve() },
        secret: 'ses-key',
        stored: { metadata: { issuer: 'AWS SES', username: 'AKIAOLD' }, value: 'secret' },
      }),
    ).resolves.toStrictEqual({
      failure: {
        kind: 'failed',
        reason: '"ses-key" lacks the settings profile, user, region, from in its Settings section',
        step: 'read-settings',
      },
      ok: false,
    });
  });
});
