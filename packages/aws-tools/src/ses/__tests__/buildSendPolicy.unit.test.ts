import { describe, expect, it } from 'vitest';

import { arePoliciesEqual, buildSendPolicy } from '../buildSendPolicy.ts';

const INPUT = {
  accountId: '123456789012',
  from: 'sign-in@example.com',
  identity: 'example.com',
  region: 'ca-central-1',
};

describe(buildSendPolicy, () => {
  it('allows SendEmail on the identity from the From address alone, under a name taken from its local part', () => {
    expect(buildSendPolicy(INPUT)).toStrictEqual({
      document: {
        Version: '2012-10-17',
        Statement: [
          {
            Effect: 'Allow',
            Action: 'ses:SendEmail',
            Resource: 'arn:aws:ses:ca-central-1:123456789012:identity/example.com',
            Condition: { StringEquals: { 'ses:FromAddress': 'sign-in@example.com' } },
          },
        ],
      },
      name: 'ses-send-sign-in',
    });
  });
});

describe(arePoliciesEqual, () => {
  const { document } = buildSendPolicy(INPUT);

  it('treats a document whose keys are in another order as equal', () => {
    const reordered: unknown = JSON.parse(
      '{"Statement":[{"Condition":{"StringEquals":{"ses:FromAddress":"sign-in@example.com"}},' +
        '"Resource":"arn:aws:ses:ca-central-1:123456789012:identity/example.com",' +
        '"Action":"ses:SendEmail","Effect":"Allow"}],"Version":"2012-10-17"}',
    );

    expect(arePoliciesEqual(document, reordered)).toBe(true);
  });

  it('ignores a statement label', () => {
    const labelled: unknown = JSON.parse(
      '{"Version":"2012-10-17","Statement":[{"Sid":"SendSignInMail","Effect":"Allow","Action":"ses:SendEmail",' +
        '"Resource":"arn:aws:ses:ca-central-1:123456789012:identity/example.com",' +
        '"Condition":{"StringEquals":{"ses:FromAddress":"sign-in@example.com"}}}]}',
    );

    expect(arePoliciesEqual(labelled, document)).toBe(true);
  });

  it('treats a document for another From address as different', () => {
    expect(arePoliciesEqual(document, buildSendPolicy({ ...INPUT, from: 'other@example.com' }).document)).toBe(false);
  });
});
