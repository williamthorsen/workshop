import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { installFakeConsumerClis } from '../../test-utils/installFakeConsumerClis.ts';
import { FAKE_OP_CREDENTIAL, FAKE_OP_ITEM_ID, installFakeOp } from '../../test-utils/installFakeOp.ts';

const ENTRY_POINT = path.join(import.meta.dirname, '../thor-secret.ts');
const GITHUB = 'github:owner/repo/TOKEN';
const VERCEL = 'vercel:team/project/TOKEN';

describe('thor-secret push', () => {
  it('copies the value to gh and vercel on stdin alone and records both pushes in one edit', () => {
    using op = installFakeOp({ itemFixture: 'item-with-consumers.json' });
    using clis = installFakeConsumerClis();
    const configPath = op.tree.write('config.yaml', 'backend: 1password\n1password:\n  vault: wiring\n');

    const { status, stderr, stdout } = spawnSync(
      process.execPath,
      [ENTRY_POINT, 'push', '--config', configPath, 'example-service', '--account', 'example-account'],
      {
        encoding: 'utf8',
        env: {
          ...op.env,
          ...clis.env,
          HOME: op.tree.dir,
          OP_SERVICE_ACCOUNT_TOKEN: 'ops_wiring-test-token',
          PATH: `${op.binDir}${path.delimiter}${clis.binDir}`,
        },
      },
    );

    expect({ status, stderr, stdout }).toStrictEqual({
      status: 0,
      stderr: '',
      stdout: [
        `pushed ${GITHUB}`,
        `pushed ${VERCEL}`,
        'pushed 2 of 2 consumers of example-service:example-account',
        '',
      ].join('\n'),
    });
    const cliCalls = clis.readCalls();
    expect(cliCalls.map(({ args, program }) => [program, ...args.slice(0, 2)].join(' '))).toStrictEqual([
      'gh secret set',
      'vercel env ls',
      'vercel env add',
      'vercel env ls',
    ]);
    expect(cliCalls.filter(({ stdin }) => stdin !== '').map(({ stdin }) => stdin)).toStrictEqual([
      FAKE_OP_CREDENTIAL,
      FAKE_OP_CREDENTIAL,
    ]);
    expect(JSON.stringify(cliCalls.map(({ args }) => args))).not.toContain(FAKE_OP_CREDENTIAL);

    const edit = op.readCalls().at(-1);
    expect(edit?.args).toStrictEqual(['item', 'edit', FAKE_OP_ITEM_ID, '--vault', 'wiring', '--format', 'json']);
    expect(edit?.stdin.match(/"value":"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z sha256:[0-9a-f]{16}"/g)).toHaveLength(2);
  });
});
