import { describe, expect, it } from 'vitest';

import type { SecretListEntry } from '../../bin/listSecrets.ts';
import { buildExpiryNotice, buildFailureNotice, selectDueSecrets } from '../buildExpiryNotice.ts';

describe(selectDueSecrets, () => {
  it.each([14, 7, 1, 0, -3])('keeps a secret with %i days left under a lead time of 14', (daysLeft) => {
    const entries = [buildEntry('token', daysLeft)];

    expect(selectDueSecrets({ secrets: entries }, 14)).toStrictEqual(entries);
  });

  it.each([13, 8, 6, 2, 15])('drops a secret with %i days left under a lead time of 14', (daysLeft) => {
    expect(selectDueSecrets({ secrets: [buildEntry('token', daysLeft)] }, 14)).toStrictEqual([]);
  });

  it('drops the 7-day threshold under a lead time shorter than 7 days', () => {
    const entries = [buildEntry('at-lead', 5), buildEntry('at-seven', 7), buildEntry('at-one', 1)];

    expect(selectDueSecrets({ secrets: entries }, 5).map(({ address }) => address)).toStrictEqual([
      'at-lead',
      'at-one',
    ]);
  });

  it('drops a secret without an expiry', () => {
    expect(selectDueSecrets({ secrets: [buildEntry('token', null)] }, 14)).toStrictEqual([]);
  });
});

describe(buildExpiryNotice, () => {
  it('returns undefined when no secret is due', () => {
    expect(buildExpiryNotice([])).toBeUndefined();
  });

  it('names one secret with its days left', () => {
    expect(buildExpiryNotice([buildEntry('npm-token', 7)])).toStrictEqual({
      body: 'npm-token (7d)',
      title: 'thor-secret: 1 secret expires soon',
    });
  });

  it('names several secrets in order, one expiring today as today and an expired one as expired', () => {
    expect(
      buildExpiryNotice([buildEntry('old', -2), buildEntry('today', 0), buildEntry('github-token:me', 1)]),
    ).toStrictEqual({
      body: 'old (expired), today (today), github-token:me (1d)',
      title: 'thor-secret: 3 secrets expire soon',
    });
  });
});

describe(buildFailureNotice, () => {
  it('names the failure and the command that diagnoses it', () => {
    expect(buildFailureNotice('1Password rejected the token.')).toStrictEqual({
      body: '1Password rejected the token. Run thor-secret expiry-check status.',
      title: 'thor-secret: expiry check failed',
    });
  });
});

// region | Helpers

/** Builds a listed secret with the address and days left, and nothing else set. */
function buildEntry(address: string, daysLeft: number | null): SecretListEntry {
  return {
    account: null,
    address,
    consumers: [],
    daysLeft,
    expiresOn: daysLeft === null ? null : '2027-01-01',
    issuer: null,
    renewalUrl: null,
    scope: null,
    tokenLabel: null,
    service: address,
  };
}

// endregion | Helpers
