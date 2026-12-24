import { spawn } from 'node:child_process';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createFakeVercelApi,
  createFakeVercelToken,
  type FakeVercelApi,
} from '../../issuers/test-utils/createFakeVercelApi.ts';
import { serveFakeVercelApi } from '../../issuers/test-utils/serveFakeVercelApi.ts';
import { type InstalledFakeConsumerClis, installFakeConsumerClis } from '../../test-utils/installFakeConsumerClis.ts';
import { FAKE_OP_CREDENTIAL, type InstalledFakeOp, installFakeOp } from '../../test-utils/installFakeOp.ts';

const ENTRY_POINT = path.join(import.meta.dirname, '../thor-secret.ts');
const DAY = 24 * 60 * 60 * 1000;
const SECRET = ['example-service', '--account', 'example-account'];

describe('thor-secret rotate', () => {
  it('creates the successor through the API that the environment names, stores it, pushes it, and redeploys', async () => {
    using op = installFakeOp({ itemFixture: 'item-with-vercel-issuer.json' });
    using clis = installFakeConsumerClis();
    const world = { api: createApi(), clis, op };
    await using served = await serveFakeVercelApi(world.api);

    const before = Date.now();
    const result = await runThorSecret(['rotate', ...SECRET], world, served.url);
    const after = Date.now();
    const created = world.api.tokens.find(({ id }) => id === 'tok_new1');
    const expiresOn = new Date(created?.expiresAt ?? 0).toISOString().slice(0, 10);

    expect(result).toStrictEqual({
      status: 0,
      stderr: '',
      stdout: [
        `created token tok_new1 with example-service:example-account, expiring ${expiresOn}`,
        'stored example-service:example-account',
        'pushed github:owner/repo/TOKEN',
        'pushed vercel:team/project/TOKEN',
        'redeployed team/project, serving https://redeployed-project-abc.vercel.app',
        'token tok_old is ready to revoke once nothing uses it; revoke it with thor-secret revoke example-service --account example-account --confirm tok_old',
        '',
      ].join('\n'),
    });
    expect(created?.expiresAt).toBeGreaterThanOrEqual(before + 30 * DAY);
    expect(created?.expiresAt).toBeLessThanOrEqual(after + 30 * DAY);
    const newValue = created?.value ?? 'unset';
    const store = world.op.readCalls().find(({ args }) => args[1] === 'edit');
    expect(store?.stdin).toContain(newValue);
    expect(store?.stdin).toContain('"value":"tok_old"');
    const cliArgs = JSON.stringify(world.clis.readCalls().map(({ args }) => args));
    for (const value of [FAKE_OP_CREDENTIAL, newValue]) {
      expect(cliArgs).not.toContain(value);
      expect(result.stdout).not.toContain(value);
    }
    expect(world.clis.readCalls().filter(({ args }) => args[0] === 'redeploy')).toHaveLength(1);
  });

  it('sends only GET requests under --dry-run', async () => {
    using op = installFakeOp({ itemFixture: 'item-with-vercel-issuer.json' });
    using clis = installFakeConsumerClis();
    const world = { api: createApi(), clis, op };
    await using served = await serveFakeVercelApi(world.api);

    const result = await runThorSecret(['rotate', ...SECRET, '--dry-run'], world, served.url);

    expect(result.status).toBe(0);
    expect(world.api.requests.map(({ method, path: requested }) => `${method} ${requested}`)).toStrictEqual([
      'GET /v5/user/tokens/current',
      'GET /v6/user/tokens',
    ]);
    expect(world.op.readCalls().some(({ args }) => args[1] === 'edit')).toBe(false);
  });
});

// region | Helpers

/** Builds a fake Vercel API holding the vault item's token, a Full Account token with a lifetime of 30 days. */
function createApi(): FakeVercelApi {
  const now = Date.now();

  return createFakeVercelApi({
    now,
    tokens: [
      createFakeVercelToken({
        createdAt: now - 10 * DAY,
        expiresAt: now + 20 * DAY,
        id: 'tok_old',
        value: FAKE_OP_CREDENTIAL,
      }),
    ],
  });
}

/** Runs the entry point with the fakes on `PATH`, without blocking the event loop that serves the fake API. */
function runThorSecret(
  args: readonly string[],
  { clis, op }: { clis: InstalledFakeConsumerClis; op: InstalledFakeOp },
  apiUrl: string,
): Promise<{ status: number | null; stderr: string; stdout: string }> {
  const configPath = op.tree.write('config.yaml', 'backend: 1password\n1password:\n  vault: wiring\n');
  const child = spawn(process.execPath, [ENTRY_POINT, args[0] ?? '', '--config', configPath, ...args.slice(1)], {
    env: {
      ...op.env,
      ...clis.env,
      HOME: op.tree.dir,
      OP_SERVICE_ACCOUNT_TOKEN: 'ops_wiring-test-token',
      PATH: `${op.binDir}${path.delimiter}${clis.binDir}`,
      THOR_SECRET_VERCEL_API_URL: apiUrl,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
  child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));

  return new Promise((resolve) => child.on('close', (status) => resolve({ status, stderr, stdout })));
}

// endregion | Helpers
