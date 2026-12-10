import { createTextBuffer } from '@williamthorsen/toolbelt.cli/candidate';
import { describe, expect, it } from 'vitest';

import { buildSendPolicy } from '../../ses/buildSendPolicy.ts';
import type { PendingKey } from '../../ses/createPendingKeyStore.ts';
import { run, type RunEffects } from '../run.ts';
import {
  createProvisionWorld,
  FAKE_PENDING_PATH,
  FAKE_SECRET,
  type FakeUser,
  type FakeWorldSeed,
} from '../test-utils/createProvisionWorld.ts';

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

const DEPLOYMENT = 'https://app-prod.vercel.app';

const PREFIX = 'thor-aws ses provision-sender: ';

describe('thor-aws ses provision-sender', () => {
  describe('given a user that does not exist', () => {
    it('creates the user, its policy, and a key, proves the key, and sets it in Vercel', async () => {
      const world = createProvisionWorld();

      const { exitCode, stderr, stdout } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.events).toStrictEqual([
        'aws createUser app-ses',
        'aws putUserPolicy ses-send-sign-in',
        'aws createAccessKey AKIANEW1',
        'pending write',
        'aws sendProofEmail AKIANEW1 from sign-in@example.com',
        'aws sendProofEmail AKIANEW1 from thor-aws-proof@example.com',
        'vercel setSensitiveVariable SES_ACCESS_KEY_ID',
        'vercel setSensitiveVariable SES_SECRET_ACCESS_KEY',
        'pending delete',
      ]);
      expect(world.users['app-ses']?.tags).toStrictEqual({ 'vercel-project': 'app' });
      expect(world.variables).toStrictEqual({
        'app:SES_ACCESS_KEY_ID': 'AKIANEW1',
        'app:SES_SECRET_ACCESS_KEY': FAKE_SECRET,
      });
      expect(stdout).toBe('');
      expect(stderr).toBe(
        [
          'created user app-ses, tagged vercel-project=app',
          'put policy ses-send-sign-in: SendEmail on example.com from sign-in@example.com',
          `created key AKIANEW1 and saved it to ${FAKE_PENDING_PATH}`,
          'proved key AKIANEW1: a send from sign-in@example.com was accepted, and one from thor-aws-proof@example.com was refused',
          'set SES_ACCESS_KEY_ID and SES_SECRET_ACCESS_KEY in app for Production and Preview',
          `deleted ${FAKE_PENDING_PATH}`,
          'put key AKIANEW1 in place for user app-ses, which had no previous key',
        ]
          .map((line) => `${PREFIX}${line}\n`)
          .join(''),
      );
    });
  });

  describe('given a user with one key', () => {
    it('deletes the previous key only after both variables are set and production is redeployed', async () => {
      const world = createProvisionWorld({ deploymentUrl: DEPLOYMENT, users: { 'app-ses': createUser() } });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.events).toStrictEqual([
        'aws createAccessKey AKIANEW1',
        'pending write',
        'aws sendProofEmail AKIANEW1 from sign-in@example.com',
        'aws sendProofEmail AKIANEW1 from thor-aws-proof@example.com',
        'vercel setSensitiveVariable SES_ACCESS_KEY_ID',
        'vercel setSensitiveVariable SES_SECRET_ACCESS_KEY',
        `vercel redeploy ${DEPLOYMENT}`,
        'aws deleteAccessKey AKIAOLD',
        'pending delete',
      ]);
      expect(world.users['app-ses']?.keys).toStrictEqual(['AKIANEW1']);
      expect(stderr).toContain(`${PREFIX}redeployed ${DEPLOYMENT} to production as https://app-next.vercel.app\n`);
      expect(stderr).toContain(`${PREFIX}replaced key AKIAOLD with key AKIANEW1 for user app-ses\n`);
    });

    it('tags a user that has no tag, and puts a policy that differs', async () => {
      const world = createProvisionWorld({
        deploymentUrl: DEPLOYMENT,
        users: { 'app-ses': createUser({ policies: { 'ses-send-sign-in': { Version: 'old' } }, tags: {} }) },
      });

      await runWorld(world.effects);

      expect(world.events.slice(0, 2)).toStrictEqual(['aws tagUser app-ses', 'aws putUserPolicy ses-send-sign-in']);
      expect(world.users['app-ses']?.tags).toStrictEqual({ 'vercel-project': 'app' });
    });

    it('refuses to delete the previous key when the project has no production deployment to redeploy', async () => {
      const world = createProvisionWorld({ users: { 'app-ses': createUser() } });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(1);
      expect(world.events).toStrictEqual([]);
      expect(stderr).toContain('app does not have a ready production deployment to redeploy');
    });
  });

  describe('given a user that another project uses', () => {
    it.each([
      { description: 'a tag that names another project', user: createUser({ tags: { 'vercel-project': 'other' } }) },
      { description: 'two keys', user: createUser({ keys: ['AKIAONE', 'AKIATWO'] }) },
    ])('refuses a user with $description, changing nothing', async ({ user }) => {
      const world = createProvisionWorld({ deploymentUrl: DEPLOYMENT, users: { 'app-ses': user } });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(1);
      expect(world.events).toStrictEqual([]);
      expect(stderr).toMatch(/^thor-aws ses provision-sender: user app-ses /);
    });
  });

  describe('given a pending key', () => {
    it('resumes from it, even when the user has two keys, and deletes the other one', async () => {
      const world = createProvisionWorld({
        deploymentUrl: DEPLOYMENT,
        pending: createPending(),
        users: { 'app-ses': createUser({ keys: ['AKIAOLD', 'AKIAPEND'] }) },
      });

      const { exitCode } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.events).toStrictEqual([
        'aws sendProofEmail AKIAPEND from sign-in@example.com',
        'aws sendProofEmail AKIAPEND from thor-aws-proof@example.com',
        'vercel setSensitiveVariable SES_ACCESS_KEY_ID',
        'vercel setSensitiveVariable SES_SECRET_ACCESS_KEY',
        `vercel redeploy ${DEPLOYMENT}`,
        'aws deleteAccessKey AKIAOLD',
        'pending delete',
      ]);
    });

    it('finishes without a redeploy when the previous key is already gone', async () => {
      const world = createProvisionWorld({
        pending: createPending(),
        users: { 'app-ses': createUser({ keys: ['AKIAPEND'] }) },
      });

      const { exitCode } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.events.some((event) => event.startsWith('vercel redeploy'))).toBe(false);
      expect(world.events.at(-1)).toBe('pending delete');
    });

    it('discards a pending key that IAM no longer has, and starts afresh', async () => {
      const world = createProvisionWorld({
        deploymentUrl: DEPLOYMENT,
        pending: createPending(),
        users: { 'app-ses': createUser() },
      });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.events.slice(0, 2)).toStrictEqual(['pending delete', 'aws createAccessKey AKIANEW1']);
      expect(stderr).toContain('discarded the pending file of key AKIAPEND, which IAM no longer has');
    });

    it('discards a pending key that IAM no longer has, whatever settings it was created with', async () => {
      const world = createProvisionWorld({
        deploymentUrl: DEPLOYMENT,
        pending: { ...createPending(), project: 'other' },
        users: { 'app-ses': createUser() },
      });

      const { exitCode } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.events[0]).toBe('pending delete');
    });

    it('exits 2 when the pending key was created for another project', async () => {
      const world = createProvisionWorld({
        pending: { ...createPending(), project: 'other' },
        users: { 'app-ses': createUser({ keys: ['AKIAPEND'] }) },
      });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(2);
      expect(stderr).toContain('holds a key created with --project other, not app');
    });
  });

  describe('when the proof fails', () => {
    it('deletes the new key and leaves Vercel and the previous key untouched', async () => {
      const world = createProvisionWorld({
        deploymentUrl: DEPLOYMENT,
        failures: {
          allowedSends: [
            { kind: 'failed', code: 'MessageRejected', detail: 'Email address is not verified', isLoginFailure: false },
          ],
        },
        users: { 'app-ses': createUser() },
      });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(1);
      expect(world.events.filter((event) => event.startsWith('vercel'))).toStrictEqual([]);
      expect(world.events.slice(-2)).toStrictEqual(['aws deleteAccessKey AKIANEW1', 'pending delete']);
      expect(world.users['app-ses']?.keys).toStrictEqual(['AKIAOLD']);
      expect(stderr).toContain('the key could not send from sign-in@example.com: Email address is not verified');
    });

    it('fails the proof when a send from another address is accepted', async () => {
      const world = createProvisionWorld({ failures: { otherSend: { kind: 'ok' } } });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(1);
      expect(stderr).toContain('the key could send from thor-aws-proof@example.com');
    });

    it('retries the accepted send while the key propagates', async () => {
      const propagating = {
        kind: 'failed',
        code: 'InvalidClientTokenId',
        detail: 'invalid',
        isLoginFailure: false,
      } as const;
      const world = createProvisionWorld({ failures: { allowedSends: [propagating, propagating] } });

      const { exitCode } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.events.filter((event) => event.startsWith('sleep'))).toStrictEqual(['sleep 2000', 'sleep 4000']);
    });
  });

  describe.each([
    {
      failures: { setSensitiveVariable: { kind: 'failed', detail: 'Not authorized' } },
      reason: 'could not set SES_ACCESS_KEY_ID in app: Not authorized',
    },
    {
      failures: { redeploy: { kind: 'failed', detail: 'Build failed' } },
      reason: `could not redeploy ${DEPLOYMENT}: Build failed`,
    },
  ] satisfies { failures: FakeWorldSeed['failures']; reason: string }[])(
    'when a Vercel step fails',
    ({ failures, reason }) => {
      it(`keeps the previous key and the pending file: ${reason}`, async () => {
        const world = createProvisionWorld({ deploymentUrl: DEPLOYMENT, failures, users: { 'app-ses': createUser() } });

        const { exitCode, stderr } = await runWorld(world.effects);

        expect(exitCode).toBe(1);
        expect(world.users['app-ses']?.keys).toStrictEqual(['AKIAOLD', 'AKIANEW1']);
        expect(world.store.pending?.accessKeyId).toBe('AKIANEW1');
        expect(stderr).toContain(`${PREFIX}${reason}\n`);
        expect(stderr).toContain(
          `${PREFIX}${FAKE_PENDING_PATH} keeps the new key; run the same command again to finish\n`,
        );
      });
    },
  );

  describe('given variable entries that one write cannot replace', () => {
    it('refuses before creating a key, naming the removals', async () => {
      const world = createProvisionWorld({
        deploymentUrl: DEPLOYMENT,
        users: { 'app-ses': createUser() },
        variableEntries: {
          SES_ACCESS_KEY_ID: [
            { createdAt: 1, gitBranch: undefined, targets: ['production'], updatedAt: 1 },
            { createdAt: 2, gitBranch: undefined, targets: ['preview'], updatedAt: 2 },
          ],
        },
      });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(1);
      expect(world.events).toStrictEqual([]);
      expect(stderr).toBe(
        `${PREFIX}SES_ACCESS_KEY_ID in app has entries for [production] and [preview], which one write for ` +
          'Production and Preview cannot replace; remove them with ' +
          'vercel env rm SES_ACCESS_KEY_ID --environment production --project app and ' +
          'vercel env rm SES_ACCESS_KEY_ID --environment preview --project app, then run the command again\n',
      );
    });

    it('replaces one entry for Production and Preview', async () => {
      const entry = { createdAt: 1, gitBranch: undefined, targets: ['production', 'preview'], updatedAt: 1 };
      const world = createProvisionWorld({
        deploymentUrl: DEPLOYMENT,
        users: { 'app-ses': createUser() },
        variableEntries: { SES_ACCESS_KEY_ID: [entry], SES_SECRET_ACCESS_KEY: [entry] },
      });

      const { exitCode } = await runWorld(world.effects);

      expect(exitCode).toBe(0);
      expect(world.variableEntries['SES_ACCESS_KEY_ID']).toHaveLength(1);
    });

    it('keeps the previous key when the entries after a write do not show the new value', async () => {
      const entry = { createdAt: 1, gitBranch: undefined, targets: ['production', 'preview'], updatedAt: 1 };
      const world = createProvisionWorld({
        deploymentUrl: DEPLOYMENT,
        failures: { skipEntryUpdate: true },
        users: { 'app-ses': createUser() },
        variableEntries: { SES_ACCESS_KEY_ID: [entry], SES_SECRET_ACCESS_KEY: [entry] },
      });

      const { exitCode, stderr } = await runWorld(world.effects);

      expect(exitCode).toBe(1);
      expect(world.users['app-ses']?.keys).toStrictEqual(['AKIAOLD', 'AKIANEW1']);
      expect(world.events.some((event) => event.startsWith('vercel redeploy'))).toBe(false);
      expect(stderr).toContain(
        'could not confirm that SES_ACCESS_KEY_ID in app holds the new value: vercel env ls lists an entry for ' +
          '[production, preview]',
      );
    });
  });

  it('deletes the new key when it cannot save it to the pending file', async () => {
    const world = createProvisionWorld({ failures: { writePending: 'EACCES' } });

    const { exitCode, stderr } = await runWorld(world.effects);

    expect(exitCode).toBe(1);
    expect(world.events.at(-1)).toBe('aws deleteAccessKey AKIANEW1');
    expect(stderr).toContain('could not save the new key');
  });

  it('never writes the secret to either stream', async () => {
    const world = createProvisionWorld({ deploymentUrl: DEPLOYMENT, users: { 'app-ses': createUser() } });

    const { stderr, stdout } = await runWorld(world.effects, ['--json']);

    expect(world.variables['app:SES_SECRET_ACCESS_KEY']).toBe(FAKE_SECRET);
    expect(`${stdout}${stderr}`).not.toContain(FAKE_SECRET);
  });

  it('prints the result as JSON under --json', async () => {
    const world = createProvisionWorld({ deploymentUrl: DEPLOYMENT, users: { 'app-ses': createUser() } });

    const { stdout } = await runWorld(world.effects, ['--json']);

    expect(JSON.parse(stdout)).toStrictEqual({
      keyId: 'AKIANEW1',
      pendingFile: null,
      previousKeyDeleted: true,
      previousKeyId: 'AKIAOLD',
      project: 'app',
      reason: null,
      redeployedUrl: 'https://app-next.vercel.app',
      steps: ['create-key', 'prove-key', 'set-variables', 'redeploy', 'delete-previous-key', 'delete-pending-file'],
      user: 'app-ses',
    });
  });

  it('prints the result of a failed run as JSON under --json, naming the pending file that it keeps', async () => {
    const world = createProvisionWorld({
      deploymentUrl: DEPLOYMENT,
      failures: { redeploy: { kind: 'failed', detail: 'Build failed' } },
      users: { 'app-ses': createUser() },
    });

    const { exitCode, stdout } = await runWorld(world.effects, ['--json']);

    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout)).toStrictEqual({
      keyId: 'AKIANEW1',
      pendingFile: FAKE_PENDING_PATH,
      previousKeyDeleted: false,
      previousKeyId: 'AKIAOLD',
      project: 'app',
      reason: `could not redeploy ${DEPLOYMENT}: Build failed`,
      redeployedUrl: null,
      steps: ['create-key', 'prove-key', 'set-variables'],
      user: 'app-ses',
    });
  });

  it('waits for the production domains to move to the redeployed deployment', async () => {
    const world = createProvisionWorld({
      deploymentUrl: DEPLOYMENT,
      failures: { servingLag: 1 },
      users: { 'app-ses': createUser() },
    });

    const { exitCode } = await runWorld(world.effects);

    expect(exitCode).toBe(0);
    expect(world.events.slice(-4)).toStrictEqual([
      `vercel redeploy ${DEPLOYMENT}`,
      'sleep 1000',
      'aws deleteAccessKey AKIAOLD',
      'pending delete',
    ]);
  });

  it('keeps the previous key when the redeployed deployment does not serve production', async () => {
    const world = createProvisionWorld({
      deploymentUrl: DEPLOYMENT,
      failures: { rolledBack: true },
      users: { 'app-ses': createUser() },
    });

    const { exitCode, stderr } = await runWorld(world.effects);

    expect(exitCode).toBe(1);
    expect(world.users['app-ses']?.keys).toStrictEqual(['AKIAOLD', 'AKIANEW1']);
    expect(world.store.pending?.accessKeyId).toBe('AKIANEW1');
    expect(stderr).toContain("the redeployed deployment does not serve app's production domains");
  });

  it('reads every state and prints the steps under --dry-run, changing nothing', async () => {
    const world = createProvisionWorld({ deploymentUrl: DEPLOYMENT, users: { 'app-ses': createUser({ tags: {} }) } });

    const { exitCode, stderr } = await runWorld(world.effects, ['--dry-run']);

    expect(exitCode).toBe(0);
    expect(world.events).toStrictEqual([]);
    expect(stderr).toBe(
      [
        'policy ses-send-sign-in is current',
        'would tag user app-ses with vercel-project=app',
        `would create a key and save it to ${FAKE_PENDING_PATH}`,
        "would prove the key with sends to SES's mailbox simulator from sign-in@example.com and from another address",
        'would set SES_ACCESS_KEY_ID and SES_SECRET_ACCESS_KEY in app for Production and Preview',
        `would redeploy ${DEPLOYMENT} to production`,
        'would delete previous key AKIAOLD',
        `would delete ${FAKE_PENDING_PATH}`,
        'dry run: changed nothing',
      ]
        .map((line) => `${PREFIX}${line}\n`)
        .join(''),
    );
  });

  describe('given an AWS call that cannot run', () => {
    it('names the login fix when the login has expired', async () => {
      const world = createProvisionWorld();
      const effects = withAccountFailure(world.effects, {
        kind: 'failed',
        code: undefined,
        detail: 'Token has expired',
        isLoginFailure: true,
      });

      const { exitCode, stderr } = await runWorld(effects);

      expect(exitCode).toBe(1);
      expect(stderr).toBe(
        `${PREFIX}could not read the account: Token has expired; run aws sso login --profile admin, then run the command again\n`,
      );
    });

    it('exits 127 when aws is not on PATH', async () => {
      const world = createProvisionWorld();

      const { exitCode, stderr } = await runWorld(withAccountFailure(world.effects, { kind: 'missing' }));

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
      '--scope',
      '--user',
    ]) {
      expect(stdout.text).toContain(option);
    }
  });
});

// region | Helpers

/** Returns a pending key that a run with `ARGS` created. */
function createPending(): PendingKey {
  return {
    accessKeyId: 'AKIAPEND',
    from: 'sign-in@example.com',
    identity: 'example.com',
    project: 'app',
    region: 'ca-central-1',
    scope: undefined,
    secretAccessKey: 'pending-secret',
  };
}

/** Returns a user that serves `app` with the current policy and one key, with the given fields replaced. */
function createUser(overrides: Partial<FakeUser> = {}): FakeUser {
  return {
    keys: ['AKIAOLD'],
    policies: { [POLICY.name]: POLICY.document },
    tags: { 'vercel-project': 'app' },
    ...overrides,
  };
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

/** Returns effects whose AWS client fails to read the account with the given failure. */
function withAccountFailure(
  effects: RunEffects,
  failure: ReturnType<ReturnType<RunEffects['createAwsClient']>['getAccountId']>,
): RunEffects {
  return {
    ...effects,
    createAwsClient: (options) => ({ ...effects.createAwsClient(options), getAccountId: () => failure }),
  };
}

// endregion | Helpers
