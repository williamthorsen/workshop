import { describe, expect, it } from 'vitest';

import type { IssueReport } from '../issueSecret.ts';
import { renderIssueJson, renderIssueText } from '../renderIssueResult.ts';

const ISSUED: IssueReport = {
  dryRun: false,
  failure: null,
  issuer: 'AWS SES',
  newValue: { expiresOn: null, id: 'AKIANEW' },
  pendingRevocation: ['AKIAOLD'],
  proof: 'proved',
  secret: 'ses-key',
  stored: true,
};

describe(renderIssueText, () => {
  it('reports each step, then the commands that push the value and revoke the one that it replaces', () => {
    expect(renderIssueText(ISSUED)).toBe(
      [
        'created AKIANEW through AWS SES',
        'stored ses-key',
        'proved AKIANEW',
        'add each consumer with thor-secret consumer add ses-key <address>, then push the value with thor-secret rotate ses-key',
        'AKIAOLD is ready to revoke once nothing uses it; revoke it with thor-secret revoke ses-key --confirm AKIAOLD',
        '',
      ].join('\n'),
    );
  });

  it('names the account in every command, and an expiry', () => {
    const text = renderIssueText({
      ...ISSUED,
      newValue: { expiresOn: '2027-01-01', id: 'AKIANEW' },
      secret: 'ses-key:ops',
    });

    expect(text).toContain('created AKIANEW through AWS SES, expiring 2027-01-01');
    expect(text).toContain('consumer add ses-key --account ops <address>');
    expect(text).toContain('rotate ses-key --account ops');
    expect(text).toContain('revoke ses-key --account ops --confirm AKIAOLD');
  });

  it('describes a dry run', () => {
    const text = renderIssueText({ ...ISSUED, dryRun: true, newValue: null, proof: null, stored: false });

    expect(text).toBe('would issue ses-key through AWS SES, recording AKIAOLD as pending revocation\n');
  });

  it('reports the step at which a failure stopped the issue', () => {
    const text = renderIssueText({
      ...ISSUED,
      failure: {
        reason: 'the key could not send; deleted the new item and deleted the new value AKIANEW',
        step: 'prove',
      },
      proof: 'failed',
      stored: false,
    });

    expect(text).toBe(
      [
        'created AKIANEW through AWS SES',
        'issue stopped at prove: the key could not send; deleted the new item and deleted the new value AKIANEW',
        '',
      ].join('\n'),
    );
  });
});

describe(renderIssueJson, () => {
  it('prints every field of the report', () => {
    expect(JSON.parse(renderIssueJson(ISSUED))).toStrictEqual({
      dryRun: false,
      failure: null,
      issuer: 'AWS SES',
      newValue: { expiresOn: null, id: 'AKIANEW' },
      pendingRevocation: ['AKIAOLD'],
      proof: 'proved',
      secret: 'ses-key',
      stored: true,
    });
  });
});
