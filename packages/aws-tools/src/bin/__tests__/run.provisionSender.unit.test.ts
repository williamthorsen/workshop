import { createTextBuffer } from '@williamthorsen/toolbelt.cli/candidate';
import { describe, expect, it } from 'vitest';

import type { AwsClient, AwsFailure } from '../../clients/aws/createAwsClient.ts';
import { buildSendPolicy } from '../../ses/buildSendPolicy.ts';
import { run, type RunEffects } from '../run.ts';
import { createProvisionWorld, type FakeUser } from '../test-utils/createProvisionWorld.ts';

const ARGS = [
  'ses',
  'provision-sender',
  '--profile',
  'admin',
  '--user',
  'app-ses',
  '--from',
  'sign-in@example.com',
  '--region',
  'ca-central-1',
  '--project',
  'app',
];

const POLICY = buildSendPolicy({
  accountId: '123456789012',
  from: 'sign-in@example.com',
  identity: 'example.com',
  region: 'ca-central-1',
});

const PREFIX = 'thor-aws ses provision-sender: ';

const ISSUE_COMMAND =
  'thor-secret issue app-ses --issuer "AWS SES" --setting profile=admin --setting user=app-ses ' +
  '--setting region=ca-central-1 --setting from=sign-in@example.com';

const ISSUE = {
  issuer: 'AWS SES',
  secret: 'app-ses',
  settings: { profile: 'admin', user: 'app-ses', region: 'ca-central-1', from: 'sign-in@example.com' },
};

const NEXT = `${PREFIX}next: issue the sender's first key with\n${ISSUE_COMMAND}\n`;

describe('thor-aws ses provision-sender', () => {
  describe('given a user that does not exist', () => {
    it('creates the user and its policy, then names the issue command', async () => {
      const world = createProvisionWorld();

      const { exitCode, stderr, stdout } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.events).toStrictEqual(['aws createUser app-ses', 'aws putUserPolicy ses-send-sign-in']);
      expect(world.users['app-ses']).toStrictEqual({
        policies: { [POLICY.name]: POLICY.document },
        tags: { 'vercel-project': 'app' },
      });
      expect(stdout).toBe('');
      expect(stderr).toBe(
        [
          'created user app-ses, tagged vercel-project=app',
          'put policy ses-send-sign-in: SendEmail on example.com from sign-in@example.com',
          'provisioned user app-ses',
        ]
          .map((line) => `${PREFIX}${line}\n`)
          .join('') + NEXT,
      );
    });
  });

  describe('given a user that exists', () => {
    it('changes nothing when the tag and policy are current, and still names the issue command', async () => {
      const world = createProvisionWorld({ users: { 'app-ses': createUser() } });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.events).toStrictEqual([]);
      expect(stderr).toBe(`${PREFIX}user app-ses is already provisioned\n${NEXT}`);
    });

    it('tags a user that has no tag, and puts a policy that differs', async () => {
      const world = createProvisionWorld({
        users: { 'app-ses': createUser({ policies: { [POLICY.name]: { Version: 'old' } }, tags: {} }) },
      });

      await runWorld(world.effects);

      expect(world.events).toStrictEqual(['aws tagUser app-ses', 'aws putUserPolicy ses-send-sign-in']);
      expect(world.users['app-ses']?.tags).toStrictEqual({ 'vercel-project': 'app' });
    });

    it('refuses a user whose tag names another project, changing nothing', async () => {
      const world = createProvisionWorld({
        users: { 'app-ses': createUser({ tags: { 'vercel-project': 'other' } }) },
      });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(1);
      expect(world.events).toStrictEqual([]);
      expect(stderr).toBe(
        `${PREFIX}user app-ses is tagged vercel-project=other, so it serves another project; ` +
          'give app a user of its own\n',
      );
    });
  });

  describe('the issue call', () => {
    it('passes the identity setting when --identity is given, even when it equals the default', async () => {
      const world = createProvisionWorld();

      const { stderr, stdout } = await runWorld(world.effects, ['--identity', 'example.com', '--json']);

      expect(stderr).toContain(`${ISSUE_COMMAND} --setting identity=example.com\n`);
      expect(parseJson(stdout)).toMatchObject({
        issue: { settings: { ...ISSUE.settings, identity: 'example.com' } },
      });
    });

    it('quotes an argument that the shell would split', async () => {
      const world = createProvisionWorld();
      const args = ARGS.map((arg) => (arg === 'app-ses' ? 'app+ses' : arg));
      const stderr = createTextBuffer();

      await run(args, world.effects, { stderr, stdout: createTextBuffer() });

      expect(stderr.text).toContain('thor-secret issue "app+ses" --issuer "AWS SES" --setting profile=admin ');
      expect(stderr.text).toContain('--setting "user=app+ses" ');
    });
  });

  it('prints the result as JSON under --json', async () => {
    const world = createProvisionWorld();

    const { stdout } = await runWorld(world.effects, ['--json']);

    expect(parseJson(stdout)).toStrictEqual({
      issue: ISSUE,
      project: 'app',
      reason: null,
      steps: ['create-user', 'put-policy'],
      user: 'app-ses',
    });
  });

  it('reports the steps that completed and the reason when a write fails', async () => {
    const world = createProvisionWorld();
    const failure: AwsFailure = { kind: 'failed', code: 'AccessDenied', detail: 'denied', isLoginFailure: false };
    const effects = withClient(world.effects, { putUserPolicy: () => failure });

    const { exitCode, stderr, stdout } = await runWorld(effects, ['--json']);

    expect(exitCode).toBe(1);
    expect(stderr).not.toContain('next:');
    expect(parseJson(stdout)).toMatchObject({ reason: expect.stringContaining('denied'), steps: ['create-user'] });
  });

  it('reads every state and prints the steps under --dry-run, changing nothing', async () => {
    const world = createProvisionWorld({ users: { 'app-ses': createUser({ tags: {} }) } });

    const { exitCode, stderr, stdout } = await runWorld(world.effects, ['--dry-run', '--json']);

    expect(exitCode).toBe(0);
    expect(world.events).toStrictEqual([]);
    expect(stderr).toBe(
      [
        'policy ses-send-sign-in is current',
        'would tag user app-ses with vercel-project=app',
        'dry run: changed nothing',
      ]
        .map((line) => `${PREFIX}${line}\n`)
        .join('') + NEXT,
    );
    expect(parseJson(stdout)).toStrictEqual({
      dryRun: true,
      issue: ISSUE,
      plannedSteps: ['tag-user'],
      project: 'app',
      user: 'app-ses',
    });
  });

  describe('given an AWS call that cannot run', () => {
    it('names the login fix when the login has expired', async () => {
      const world = createProvisionWorld();
      const effects = withClient(world.effects, {
        getAccountId: () => ({ kind: 'failed', code: undefined, detail: 'Token has expired', isLoginFailure: true }),
      });

      const { exitCode, stderr } = await runWorld(effects);

      expect(exitCode).toBe(1);
      expect(stderr).toBe(
        `${PREFIX}could not read the account: Token has expired; run aws sso login --profile admin, then run the command again\n`,
      );
    });

    it('exits 127 when aws is not on PATH', async () => {
      const world = createProvisionWorld();

      const { exitCode, stderr } = await runWorld(
        withClient(world.effects, { getAccountId: () => ({ kind: 'missing' }) }),
      );

      expect(exitCode).toBe(127);
      expect(stderr).toContain('aws is not on PATH');
    });
  });

  describe('given invalid options', () => {
    it.each([
      { args: ARGS.filter((arg) => arg !== '--profile' && arg !== 'admin'), expected: '--profile is required' },
      { args: [...ARGS, '--identity', 'me@example.com'], expected: '--identity takes a domain' },
      {
        args: ARGS.map((arg) => (arg === 'sign-in@example.com' ? 'sign in@example.com' : arg)),
        expected: '--from takes an email address',
      },
      { args: [...ARGS, '--scope', 'team'], expected: '--scope' },
    ])('exits 2: $expected', async ({ args, expected }) => {
      const world = createProvisionWorld();
      const stderr = createTextBuffer();

      const exitCode = await run(args, world.effects, { stderr, stdout: createTextBuffer() });

      expect(exitCode).toBe(2);
      expect(stderr.text).toContain(expected);
    });
  });

  it('documents every option in its help', async () => {
    const stdout = createTextBuffer();

    await run(['ses', 'provision-sender', '--help'], createProvisionWorld().effects, {
      stderr: createTextBuffer(),
      stdout,
    });

    for (const option of [
      '--dry-run',
      '--from',
      '--identity',
      '--json',
      '--profile',
      '--project',
      '--region',
      '--user',
    ]) {
      expect(stdout.text).toContain(option);
    }
    expect(stdout.text).not.toMatch(/--scope|SES_ACCESS_KEY_ID|pending/);
  });
});

// region | Helpers

/** Returns a user that serves `app` with the current policy, with the given fields replaced. */
function createUser(overrides: Partial<FakeUser> = {}): FakeUser {
  return {
    policies: { [POLICY.name]: POLICY.document },
    tags: { 'vercel-project': 'app' },
    ...overrides,
  };
}

/** Parses the JSON that a run printed. */
function parseJson(text: string): unknown {
  return JSON.parse(text);
}

/** Runs the command with `ARGS` and any extra arguments against buffers. */
async function runWorld(
  effects: RunEffects,
  extraArgs: readonly string[] = [],
): Promise<{ exitCode: number; stderr: string; stdout: string }> {
  const stderr = createTextBuffer();
  const stdout = createTextBuffer();
  const exitCode = await run([...ARGS, ...extraArgs], effects, { stderr, stdout });

  return { exitCode, stderr: stderr.text, stdout: stdout.text };
}

/** Returns effects whose AWS client has the given methods replaced. */
function withClient(effects: RunEffects, overrides: Partial<AwsClient>): RunEffects {
  return {
    ...effects,
    createAwsClient: (options) => ({ ...effects.createAwsClient(options), ...overrides }),
  };
}

// endregion | Helpers
