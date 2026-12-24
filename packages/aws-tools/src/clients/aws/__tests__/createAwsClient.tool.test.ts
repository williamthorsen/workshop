import { describe, expect, it } from 'vitest';

import { createFakeCommand, type FakeReply } from '../../test-utils/createFakeCommand.ts';
import { type AwsClient, createAwsClient } from '../createAwsClient.ts';

const SHARED_ARGS = ['--profile', 'admin', '--region', 'ca-central-1', '--output', 'json'];

const SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';

describe(createAwsClient, () => {
  it('passes the profile, the region, and JSON output on every profile call', () => {
    using fake = createFakeCommand('aws', [{ match: ['sts'], stdout: '{"Account":"123456789012"}' }]);

    const outcome = createClient(fake.env).getAccountId();

    expect(outcome).toStrictEqual({ kind: 'ok', accountId: '123456789012' });
    expect(fake.readCalls().map((call) => call.args)).toStrictEqual([['sts', 'get-caller-identity', ...SHARED_ARGS]]);
  });

  describe('getUser', () => {
    it('returns the tags of a user that exists', () => {
      using fake = createFakeCommand('aws', [
        {
          match: ['iam', 'get-user'],
          stdout: JSON.stringify({ User: { Tags: [{ Key: 'vercel-project', Value: 'app' }] } }),
        },
      ]);

      expect(createClient(fake.env).getUser('app-ses')).toStrictEqual({
        kind: 'found',
        tags: { 'vercel-project': 'app' },
      });
    });

    it('reports a user that does not exist as absent', () => {
      using fake = createFakeCommand('aws', [failWith(['iam', 'get-user'], 'NoSuchEntity', 'GetUser')]);

      expect(createClient(fake.env).getUser('app-ses')).toStrictEqual({ kind: 'absent' });
    });

    it('reports an expired login as a login failure', () => {
      using fake = createFakeCommand('aws', [
        {
          match: ['iam'],
          status: 255,
          stderr: 'Error when retrieving token from sso: Token has expired and refresh failed\n',
        },
      ]);

      expect(createClient(fake.env).getUser('app-ses')).toStrictEqual({
        kind: 'failed',
        code: undefined,
        detail: 'Error when retrieving token from sso: Token has expired and refresh failed',
        isLoginFailure: true,
      });
    });
  });

  describe('listAccessKeys', () => {
    it("returns each key's ID and creation time", () => {
      using fake = createFakeCommand('aws', [
        {
          match: ['iam', 'list-access-keys', '--user-name', 'app-ses'],
          stdout: JSON.stringify({
            AccessKeyMetadata: [
              { AccessKeyId: 'AKIAOLD', CreateDate: '2026-11-01T08:00:00+00:00', Status: 'Active' },
              { AccessKeyId: 'AKIANEW', CreateDate: '2026-12-01T08:00:00+00:00', Status: 'Active' },
            ],
          }),
        },
      ]);

      expect(createClient(fake.env).listAccessKeys('app-ses')).toStrictEqual({
        kind: 'ok',
        accessKeys: [
          { accessKeyId: 'AKIAOLD', createdAt: '2026-11-01T08:00:00+00:00' },
          { accessKeyId: 'AKIANEW', createdAt: '2026-12-01T08:00:00+00:00' },
        ],
      });
    });

    it('reports a key without a creation time as malformed output', () => {
      using fake = createFakeCommand('aws', [
        {
          match: ['iam', 'list-access-keys'],
          stdout: JSON.stringify({ AccessKeyMetadata: [{ AccessKeyId: 'AKIA' }] }),
        },
      ]);

      expect(createClient(fake.env).listAccessKeys('app-ses')).toMatchObject({
        kind: 'failed',
        detail: 'aws list-access-keys returned output of an unexpected shape',
      });
    });

    it('reports a refused call as failed, with its code', () => {
      using fake = createFakeCommand('aws', [failWith(['iam', 'list-access-keys'], 'AccessDenied', 'ListAccessKeys')]);

      expect(createClient(fake.env).listAccessKeys('app-ses')).toMatchObject({ kind: 'failed', code: 'AccessDenied' });
    });
  });

  describe('getAccessKeyLastUsed', () => {
    it('returns when the key was last used', () => {
      using fake = createFakeCommand('aws', [
        {
          match: ['iam', 'get-access-key-last-used', '--access-key-id', 'AKIAOLD'],
          stdout: JSON.stringify({
            AccessKeyLastUsed: {
              LastUsedDate: '2026-12-20T10:00:00+00:00',
              Region: 'ca-central-1',
              ServiceName: 'ses',
            },
            UserName: 'app-ses',
          }),
        },
      ]);

      expect(createClient(fake.env).getAccessKeyLastUsed('AKIAOLD')).toStrictEqual({
        kind: 'ok',
        lastUsedAt: '2026-12-20T10:00:00+00:00',
      });
    });

    it('returns undefined for a key that has not been used', () => {
      using fake = createFakeCommand('aws', [
        {
          match: ['iam', 'get-access-key-last-used'],
          stdout: JSON.stringify({ AccessKeyLastUsed: { Region: 'N/A', ServiceName: 'N/A' }, UserName: 'app-ses' }),
        },
      ]);

      expect(createClient(fake.env).getAccessKeyLastUsed('AKIANEW')).toStrictEqual({
        kind: 'ok',
        lastUsedAt: undefined,
      });
    });

    it('reports a key that IAM does not have as absent', () => {
      using fake = createFakeCommand('aws', [
        failWith(['iam', 'get-access-key-last-used'], 'NoSuchEntity', 'GetAccessKeyLastUsed'),
      ]);

      expect(createClient(fake.env).getAccessKeyLastUsed('AKIAGONE')).toStrictEqual({ kind: 'absent' });
    });

    it('reports output without the last-use record as malformed', () => {
      using fake = createFakeCommand('aws', [{ match: ['iam', 'get-access-key-last-used'], stdout: '{}' }]);

      expect(createClient(fake.env).getAccessKeyLastUsed('AKIAOLD')).toMatchObject({
        kind: 'failed',
        detail: 'aws get-access-key-last-used returned output of an unexpected shape',
      });
    });
  });

  it('reports a missing aws as missing', () => {
    const client = createAwsClient({ env: { PATH: '/nonexistent' }, profile: 'admin', region: 'ca-central-1' });

    expect(client.getAccountId()).toStrictEqual({ kind: 'missing' });
  });

  it('reports a policy that does not exist as absent, and returns the document of one that does', () => {
    using absent = createFakeCommand('aws', [failWith(['iam', 'get-user-policy'], 'NoSuchEntity', 'GetUserPolicy')]);
    using present = createFakeCommand('aws', [
      { match: ['iam', 'get-user-policy'], stdout: JSON.stringify({ PolicyDocument: { Version: '2012-10-17' } }) },
    ]);

    expect(createClient(absent.env).getUserPolicy('app-ses', 'ses-send-app')).toStrictEqual({ kind: 'absent' });
    expect(createClient(present.env).getUserPolicy('app-ses', 'ses-send-app')).toStrictEqual({
      kind: 'found',
      document: { Version: '2012-10-17' },
    });
  });

  it('passes tags and the policy document as JSON arguments', () => {
    using fake = createFakeCommand('aws', [{ match: ['iam'] }]);
    const client = createClient(fake.env);

    client.createUser('app-ses', { 'vercel-project': 'app' });
    client.putUserPolicy('app-ses', 'ses-send-app', { Version: '2012-10-17' });

    expect(fake.readCalls().map((call) => call.args)).toStrictEqual([
      [
        'iam',
        'create-user',
        '--user-name',
        'app-ses',
        '--tags',
        '[{"Key":"vercel-project","Value":"app"}]',
        ...SHARED_ARGS,
      ],
      [
        'iam',
        'put-user-policy',
        '--user-name',
        'app-ses',
        '--policy-name',
        'ses-send-app',
        '--policy-document',
        '{"Version":"2012-10-17"}',
        ...SHARED_ARGS,
      ],
    ]);
  });

  it('returns the created key and lists key IDs', () => {
    using fake = createFakeCommand('aws', [
      {
        match: ['iam', 'create-access-key'],
        stdout: JSON.stringify({ AccessKey: { AccessKeyId: 'AKIANEW', SecretAccessKey: SECRET } }),
      },
      {
        match: ['iam', 'list-access-keys'],
        stdout: JSON.stringify({ AccessKeyMetadata: [{ AccessKeyId: 'AKIAOLD' }, { AccessKeyId: 'AKIANEW' }] }),
      },
    ]);
    const client = createClient(fake.env);

    expect(client.createAccessKey('app-ses')).toStrictEqual({
      kind: 'ok',
      accessKey: { accessKeyId: 'AKIANEW', secretAccessKey: SECRET },
    });
    expect(client.listAccessKeyIds('app-ses')).toStrictEqual({ kind: 'ok', accessKeyIds: ['AKIAOLD', 'AKIANEW'] });
  });

  describe('sendProofEmail', () => {
    it('sends with the key in the environment, never in the arguments, and without the profile', () => {
      using fake = createFakeCommand('aws', [{ match: ['sesv2', 'send-email'], stdout: '{"MessageId":"1"}' }], {
        AWS_PROFILE: 'admin',
        AWS_SESSION_TOKEN: 'leftover',
      });

      const outcome = createClient(fake.env).sendProofEmail({
        accessKey: { accessKeyId: 'AKIANEW', secretAccessKey: SECRET },
        from: 'sign-in@example.com',
        to: 'success@simulator.amazonses.com',
      });

      expect(outcome).toStrictEqual({ kind: 'ok' });
      const [call] = fake.readCalls();
      expect(call?.args.join(' ')).not.toContain(SECRET);
      expect(call?.args).not.toContain('--profile');
      expect(call?.args.slice(0, 4)).toStrictEqual([
        'sesv2',
        'send-email',
        '--from-email-address',
        'sign-in@example.com',
      ]);
      expect(call?.awsEnv).toStrictEqual({
        AWS_ACCESS_KEY_ID: 'AKIANEW',
        AWS_REGION: 'ca-central-1',
        AWS_SECRET_ACCESS_KEY: SECRET,
      });
    });

    it('reports the error code of a refused send', () => {
      using fake = createFakeCommand('aws', [failWith(['sesv2', 'send-email'], 'AccessDeniedException', 'SendEmail')]);

      const outcome = createClient(fake.env).sendProofEmail({
        accessKey: { accessKeyId: 'AKIANEW', secretAccessKey: SECRET },
        from: 'other@example.com',
        to: 'success@simulator.amazonses.com',
      });

      expect(outcome).toMatchObject({ kind: 'failed', code: 'AccessDeniedException', isLoginFailure: false });
    });
  });
});

// region | Helpers

/** Creates the client under test against a fake's environment. */
function createClient(env: NodeJS.ProcessEnv): AwsClient {
  return createAwsClient({ env, profile: 'admin', region: 'ca-central-1' });
}

/** Returns a reply that fails the way `aws` reports a service error. */
function failWith(match: string[], code: string, operation: string): FakeReply {
  return {
    match,
    status: 254,
    stderr: `\nAn error occurred (${code}) when calling the ${operation} operation: refused\n`,
  };
}

// endregion | Helpers
