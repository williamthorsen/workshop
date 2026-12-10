import { describe, expect, it } from 'vitest';

import { createFakeCommand } from '../../test-utils/createFakeCommand.ts';
import { createVercelClient } from '../createVercelClient.ts';

const SECRET = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';

describe(createVercelClient, () => {
  it('sets a sensitive variable for Production and Preview with the value on stdin, never in the arguments', () => {
    using fake = createFakeCommand('vercel', [{ match: ['env', 'add'] }]);

    const outcome = createVercelClient({ env: fake.env, scope: 'team' }).setSensitiveVariable({
      name: 'SES_SECRET_ACCESS_KEY',
      project: 'app',
      value: SECRET,
    });

    expect(outcome).toStrictEqual({ kind: 'ok' });
    expect(fake.readCalls()).toStrictEqual([
      {
        args: [
          'env',
          'add',
          'SES_SECRET_ACCESS_KEY',
          '--environment',
          'production,preview',
          '--sensitive',
          '--force',
          '--yes',
          '--project',
          'app',
          '--scope',
          'team',
        ],
        awsEnv: {},
        stdin: SECRET,
      },
    ]);
  });

  describe('findProductionDeployment', () => {
    it('returns the URL of the newest deployment, whatever the listing order', () => {
      using fake = createFakeCommand('vercel', [
        {
          match: ['list'],
          stdout: JSON.stringify({
            deployments: [
              { createdAt: 100, url: 'app-old.vercel.app' },
              { createdAt: 300, url: 'app-new.vercel.app' },
              { createdAt: 200, url: 'app-mid.vercel.app' },
            ],
          }),
        },
      ]);

      const outcome = createVercelClient({ env: fake.env }).findProductionDeployment('app');

      expect(outcome).toStrictEqual({ kind: 'found', url: 'https://app-new.vercel.app' });
      expect(fake.readCalls()[0]?.args).toStrictEqual([
        'list',
        'app',
        '--environment',
        'production',
        '--status',
        'READY',
        '--json',
      ]);
    });

    it('reports a project without a ready production deployment as absent', () => {
      using fake = createFakeCommand('vercel', [{ match: ['list'], stdout: '{"deployments":[]}' }]);

      expect(createVercelClient({ env: fake.env }).findProductionDeployment('app')).toStrictEqual({ kind: 'absent' });
    });
  });

  it('returns the URL that a redeploy prints, and the last stderr line of a failed one', () => {
    using ok = createFakeCommand('vercel', [{ match: ['redeploy'], stdout: 'https://app-next.vercel.app\n' }]);
    using failed = createFakeCommand('vercel', [{ match: ['redeploy'], status: 1, stderr: 'Error: Build failed\n' }]);

    expect(createVercelClient({ env: ok.env }).redeploy('https://app-new.vercel.app')).toStrictEqual({
      kind: 'ok',
      url: 'https://app-next.vercel.app',
    });
    expect(createVercelClient({ env: failed.env }).redeploy('https://app-new.vercel.app')).toStrictEqual({
      kind: 'failed',
      detail: 'Error: Build failed',
    });
  });

  it("lists one variable's entries, with their environments and Git branches", () => {
    using fake = createFakeCommand('vercel', [
      {
        match: ['env', 'ls'],
        stdout: JSON.stringify({
          envs: [
            { key: 'SES_ACCESS_KEY_ID', target: ['production', 'preview'], createdAt: 1, updatedAt: 5 },
            { key: 'SES_ACCESS_KEY_ID', target: ['preview'], gitBranch: 'beta', createdAt: 2, updatedAt: 2 },
            { key: 'OTHER', target: ['production'], createdAt: 3, updatedAt: 3 },
          ],
        }),
      },
    ]);

    const outcome = createVercelClient({ env: fake.env, scope: 'team' }).listVariableEntries(
      'app',
      'SES_ACCESS_KEY_ID',
    );

    expect(outcome).toStrictEqual({
      kind: 'ok',
      entries: [
        { createdAt: 1, gitBranch: undefined, targets: ['production', 'preview'], updatedAt: 5 },
        { createdAt: 2, gitBranch: 'beta', targets: ['preview'], updatedAt: 2 },
      ],
    });
    expect(fake.readCalls()[0]?.args).toStrictEqual(['env', 'ls', '--project', 'app', '--json', '--scope', 'team']);
  });

  it('reports a missing vercel as missing', () => {
    expect(createVercelClient({ env: { PATH: '/nonexistent' } }).findProductionDeployment('app')).toStrictEqual({
      kind: 'missing',
    });
  });
});
