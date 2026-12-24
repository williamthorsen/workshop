import { isRecord } from '@williamthorsen/toolbelt.objects';
import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import {
  createFakeConsumerClis,
  type FakeConsumerClis,
  type FakeConsumerClisOptions,
} from '../../consumers/test-utils/createFakeConsumerClis.ts';
import { createOnePasswordStore } from '../../onepassword/createOnePasswordStore.ts';
import {
  createFakeItem,
  createFakeOp,
  type FakeOp,
  type FakeOpOptions,
} from '../../onepassword/test-utils/createFakeOp.ts';
import { run, type RunEffects } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from '../test-utils/createHarness.ts';

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};
const SECRET = 'SENTINEL-7f3a';
const GITHUB = 'github:owner/repo/TOKEN';
const VERCEL = 'vercel:team/project/TOKEN';
const KEY_ID = 'vercel:team/project/TOKEN_ID#username';
/** The value of the `username` field in the recorded items of the fixtures. */
const FIXTURE_USERNAME = 'probe-user';
const NOW = new Date('2026-12-23T15:00:00Z');

describe('push', () => {
  it('pushes the value to every consumer, prints each outcome, and records the pushes for list', async () => {
    const world = createWorld();

    const result = await run(['push', 'token', '--account', 'me'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [`pushed ${GITHUB}`, `pushed ${VERCEL}`, 'pushed 2 of 2 consumers of token:me', ''].join('\n'),
    });
    expect(world.clis.githubSecrets.get('owner/repo/TOKEN')).toBe(SECRET);
    const listed = await run(['list', '--json'], world.effects);
    expect(listed.stdout).toContain('"behind": false');
    expect(listed.stdout).not.toContain('"behind": true');
  });

  it('goes on past a failed consumer, records the others, and exits 1', async () => {
    const world = createWorld({
      clis: { failures: { 'gh secret set': { status: 1, stderr: 'HTTP 404: Not Found\n' } } },
    });

    const result = await run(['push', 'token', '-a', 'me'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 1,
      stderr: '',
      stdout: [
        `failed ${GITHUB}: HTTP 404: Not Found`,
        `pushed ${VERCEL}`,
        'pushed 1 of 2 consumers of token:me; 1 failed',
        '',
      ].join('\n'),
    });
    const listed = await run(['list', '--json'], world.effects);
    expect(listed.stdout).toMatch(/"address": "github:owner\/repo\/TOKEN",\s*"pushedAt": null,\s*"behind": true/);
    expect(listed.stdout).toMatch(
      /"address": "vercel:team\/project\/TOKEN",\s*"pushedAt": "2026-12-23T15:00:00Z",\s*"behind": false/,
    );
  });

  it("pushes a #username consumer the item's username and lists it as behind once the username changes", async () => {
    const world = createWorld({ consumers: [{ address: VERCEL }, { address: KEY_ID }], stdin: SECRET });

    const result = await run(['push', 'token', '--account', 'me'], world.effects);

    expect(result.exitCode).toBe(0);
    const writes = world.clis.calls.filter(({ args }) => args[1] === 'add');
    expect(writes.map(({ args, stdin }) => [args[2], stdin])).toStrictEqual([
      ['TOKEN', SECRET],
      ['TOKEN_ID', FIXTURE_USERNAME],
    ]);
    expect((await run(['list', '--json'], world.effects)).stdout).not.toContain('"behind": true');

    await run(['set', 'token', '--account', 'me', '--username', 'AKIANEW'], world.effects);

    const listed = await run(['list', '--json'], world.effects);
    expect(listed.stdout).toMatch(/"address": "vercel:team\/project\/TOKEN",\s*"pushedAt": "[^"]+",\s*"behind": false/);
    expect(listed.stdout).toMatch(
      /"address": "vercel:team\/project\/TOKEN_ID#username",\s*"pushedAt": "[^"]+",\s*"behind": true/,
    );
  });

  it('fails a #username consumer of an item without a username alone, and exits 1', async () => {
    const world = createWorld({ consumers: [{ address: KEY_ID }, { address: GITHUB }], username: '' });

    const result = await run(['push', 'token', '--account', 'me'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 1,
      stderr: '',
      stdout: [
        `failed ${KEY_ID}: the item does not have a username`,
        `pushed ${GITHUB}`,
        'pushed 1 of 2 consumers of token:me; 1 failed',
        '',
      ].join('\n'),
    });
    expect(world.clis.calls.map(({ program }) => program)).toStrictEqual(['gh']);
  });

  it('prints the result as JSON under --json', async () => {
    const world = createWorld({ clis: { missing: ['vercel'] } });

    const result = await run(['push', 'token', '-a', 'me', '--json'], world.effects);

    expect(result.exitCode).toBe(1);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      secret: 'token:me',
      consumers: [
        { address: GITHUB, status: 'pushed', pushedAt: '2026-12-23T15:00:00Z', detail: null },
        { address: VERCEL, status: 'failed', pushedAt: null, detail: 'vercel is not on PATH; install the Vercel CLI' },
      ],
      recorded: true,
    });
  });

  it('writes nothing under --dry-run', async () => {
    const world = createWorld();

    const result = await run(['push', 'token', '-a', 'me', '--dry-run'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [`would push ${GITHUB}`, `would push ${VERCEL}`, 'would push 2 of 2 consumers of token:me', ''].join(
        '\n',
      ),
    });
    expect(world.clis.calls.map(({ args, program }) => `${program} ${args[0]} ${args[1]}`)).toStrictEqual([
      'vercel env ls',
    ]);
    expect(world.op.calls.map(({ args }) => args[1])).toStrictEqual(['list', 'get']);
  });

  it('keeps the value out of every argument and both streams, on success and on failure', async () => {
    const world = createWorld({
      clis: { failures: { 'vercel env add': { status: 1, stderr: `rejected ${SECRET}\n` } } },
    });

    const results = [
      await run(['push', 'token', '-a', 'me'], world.effects),
      await run(['push', 'token', '-a', 'me', '--json'], world.effects),
    ];

    const args = [...world.clis.calls.map(({ args }) => args), ...world.op.calls.map(({ args }) => args)];
    expect(JSON.stringify(args)).not.toContain(SECRET);
    expect(JSON.stringify(results)).not.toContain(SECRET);
    expect(results[0]?.stdout).toContain('vercel exited 1; its report is withheld, since it may contain the secret');
  });

  it('reports the pushes that were made and exits 3 when recording them fails', async () => {
    const world = createWorld({
      op: { failures: { 'item edit': { status: 1, stderr: '[ERROR] 2026/12/23 05:00:56 Too many requests.\n' } } },
    });

    const text = await run(['push', 'token', '-a', 'me'], world.effects);
    const json = await run(['push', 'token', '-a', 'me', '--json'], world.effects);

    expect(text.exitCode).toBe(3);
    expect(text.stdout).toContain('pushed 2 of 2 consumers of token:me');
    expect(text.stderr).toBe(
      'thor-secret: push: the pushes were not recorded: 1Password: `op` exited 1 without storing the secret. ' +
        'Its report is withheld, since it may contain the secret.\n',
    );
    expect(json.exitCode).toBe(3);
    expect(JSON.parse(json.stdout)).toMatchObject({ recorded: false });
  });

  it('says that a secret without consumers has none and exits 0', async () => {
    const world = createWorld({ consumers: [] });

    const result = await run(['push', 'token', '-a', 'me'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: 'thor-secret: push: "token:me" has no consumers; add one with thor-secret consumer add\n',
      stdout: '',
    });
  });

  it('exits 1 when the secret is not stored', async () => {
    const world = createWorld();

    const result = await run(['push', 'other'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 1,
      stderr: 'thor-secret: push: The secret "other" is not stored.\n',
      stdout: '',
    });
    expect(world.clis.calls).toStrictEqual([]);
  });

  it('refuses the keychain backend with exit 2, before opening a store', async () => {
    const harness = createHarness();

    const result = await run(['push', 'token'], harness.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(
      'thor-secret: `push` requires the 1password backend. Select it with --backend 1password or in the config.',
    );
    expect(harness.state.openedVaults).toStrictEqual([]);
  });

  it('states its requirements and request cost in its help', async () => {
    const result = await run(['push', '--help'], createHarness().effects);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('Requires gh and vercel on PATH');
    expect(result.stdout).toContain('A push that records makes 9 requests to 1Password');
    expect(result.stdout).toContain('A Vercel push does not redeploy');
  });
});

// region | Helpers

/**
 * Builds effects whose 1Password store runs over a fake vault holding `token:me`, with the GitHub and Vercel
 * consumers unless `consumers` names others, and whose `gh` and `vercel` are in-memory fakes.
 */
function createWorld({
  clis: clisOptions = {},
  consumers = [{ address: GITHUB }, { address: VERCEL }],
  op: opOptions = {},
  stdin,
  username,
}: {
  clis?: FakeConsumerClisOptions;
  consumers?: ReadonlyArray<{ address: string }>;
  op?: FakeOpOptions;
  /** What `set` reads as the value. */
  stdin?: string;
  /** Replaces the value of the fixture's `username` field. */
  username?: string;
} = {}): { clis: FakeConsumerClis; effects: RunEffects; op: FakeOp } {
  const item = createFakeItem({ consumers, credential: SECRET, id: 'id-token', title: 'token:me' });
  const fields = Array.isArray(item['fields']) ? item['fields'] : [];
  const op = createFakeOp({
    ...opOptions,
    items: [
      username === undefined
        ? item
        : {
            ...item,
            fields: fields.map((field: unknown) =>
              isRecord(field) && field['id'] === 'username' ? { ...field, value: username } : field,
            ),
          },
    ],
  });
  const clis = createFakeConsumerClis(clisOptions);
  const harness = createHarness({ config: ONEPASSWORD_CONFIG, now: NOW, ...(stdin !== undefined && { stdin }) });
  const effects: RunEffects = {
    ...harness.effects,
    openOnePasswordStore: (vault) =>
      createOnePasswordStore({ resolveToken: () => 'ops_token', runOp: op.runOp, vault }),
    runConsumerCli: clis.runCli,
  };

  return { clis, effects, op };
}

// endregion | Helpers
