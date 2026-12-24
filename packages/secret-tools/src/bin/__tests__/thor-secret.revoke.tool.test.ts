import { spawn } from 'node:child_process';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  createFakeVercelApi,
  createFakeVercelToken,
  type FakeVercelApi,
} from '../../issuers/test-utils/createFakeVercelApi.ts';
import { serveFakeVercelApi } from '../../issuers/test-utils/serveFakeVercelApi.ts';
import { FAKE_OP_CREDENTIAL, type InstalledFakeOp, installFakeOp } from '../../test-utils/installFakeOp.ts';

const ENTRY_POINT = path.join(import.meta.dirname, '../thor-secret.ts');
const OLD = 'vcp_OLDvalue-a1b2c3';
const SECRET = ['example-service', '--account', 'example-account'];

describe('thor-secret revoke', () => {
  it('deletes the confirmed token through the API that the environment names and removes it from the item', async () => {
    using op = installFakeOp({ itemFixture: 'item-with-pending-revocation.json' });
    const api = createApi();
    await using served = await serveFakeVercelApi(api);

    const result = await runThorSecret(['revoke', ...SECRET, '--confirm', 'tok_old'], op, served.url);

    expect(result).toMatchObject({ status: 0, stderr: '' });
    expect(result.stdout).toContain(
      'revoked token tok_old; removed it from the tokens pending revocation on example-service:example-account',
    );
    expect(api.requests.map(({ method, path: requested }) => `${method} ${requested}`)).toStrictEqual([
      'GET /v6/user/tokens',
      'DELETE /v3/user/tokens/tok_old',
    ]);
    const edit = op.readCalls().find(({ args }) => args[1] === 'edit');
    expect(edit?.stdin).not.toContain('pending revocation');
    expect(result.stdout).not.toContain(FAKE_OP_CREDENTIAL);
  });

  it('lists the pending token and sends only a GET request without --confirm', async () => {
    using op = installFakeOp({ itemFixture: 'item-with-pending-revocation.json' });
    const api = createApi();
    await using served = await serveFakeVercelApi(api);

    const result = await runThorSecret(['revoke', ...SECRET], op, served.url);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain('token tok_old  deploy');
    expect(api.requests.map(({ method }) => method)).toStrictEqual(['GET']);
    expect(op.readCalls().some(({ args }) => args[1] === 'edit')).toBe(false);
  });
});

// region | Helpers

/** Builds a fake Vercel API holding the vault item's current token, a Full Account token, and the old one. */
function createApi(): FakeVercelApi {
  return createFakeVercelApi({
    tokens: [
      createFakeVercelToken({ id: 'tok_new', value: FAKE_OP_CREDENTIAL }),
      createFakeVercelToken({ id: 'tok_old', name: 'deploy', value: OLD }),
    ],
  });
}

/** Runs the entry point with the fake `op` on `PATH`, without blocking the event loop that serves the fake API. */
function runThorSecret(
  args: readonly string[],
  op: InstalledFakeOp,
  apiUrl: string,
): Promise<{ status: number | null; stderr: string; stdout: string }> {
  const configPath = op.tree.write('config.yaml', 'backend: 1password\n1password:\n  vault: wiring\n');
  const child = spawn(process.execPath, [ENTRY_POINT, args[0] ?? '', '--config', configPath, ...args.slice(1)], {
    env: {
      ...op.env,
      HOME: op.tree.dir,
      OP_SERVICE_ACCOUNT_TOKEN: 'ops_wiring-test-token',
      PATH: op.binDir,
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
