import { describe, expect, it } from 'vitest';

import { buildIssueCall } from '../buildIssueCall.ts';
import type { ProvisionOptions } from '../validateProvisionOptions.ts';

const OPTIONS: ProvisionOptions = {
  from: 'sign-in@example.com',
  identity: 'example.com',
  identityFlag: undefined,
  profile: 'admin',
  project: 'app',
  region: 'ca-central-1',
  user: 'app-ses',
};

describe(buildIssueCall, () => {
  it('names the secret after the user and leaves out a defaulted identity', () => {
    expect(buildIssueCall(OPTIONS)).toStrictEqual({
      issuer: 'AWS SES',
      secret: 'app-ses',
      settings: { profile: 'admin', user: 'app-ses', region: 'ca-central-1', from: 'sign-in@example.com' },
    });
  });

  it('passes the identity as given, last among the settings', () => {
    const call = buildIssueCall({ ...OPTIONS, identity: 'mail.example.com', identityFlag: 'mail.example.com' });

    expect(Object.entries(call.settings).at(-1)).toStrictEqual(['identity', 'mail.example.com']);
  });
});
