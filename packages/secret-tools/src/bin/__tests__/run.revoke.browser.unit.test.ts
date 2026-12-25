import { describe, expect, it } from 'vitest';

import { DevToolsError } from '../../portable/openDevToolsPage.ts';
import { run } from '../run.ts';
import { createHarness } from '../test-utils/createHarness.ts';
import {
  createRevokeWorld,
  expectUnchanged,
  GITHUB,
  readMetadata,
  STALE_RECORD,
} from '../test-utils/createRevokeWorld.ts';

describe('revoke in the browser', () => {
  const ATLASSIAN = {
    issuer: 'Atlassian',
    pendingRevocation: 'old 2026-06',
    renewalUrl: 'https://id.atlassian.com/tokens',
  };
  const ENDPOINT = 'http://127.0.0.1:19400';
  const SELECTORS = {
    confirmSelector: '[data-testid="confirm"]',
    dialogSelector: '[role="dialog"]',
    revokeSelector: '[data-testid="deleteApiToken-old 2026-06"]',
  };
  const BROWSER_ARGS = [
    '--endpoint',
    ENDPOINT,
    '--revoke-selector',
    SELECTORS.revokeSelector,
    '--dialog-selector',
    SELECTORS.dialogSelector,
    '--confirm-selector',
    SELECTORS.confirmSelector,
    '--timeout',
    '2',
  ];
  const CONFIRM_ARGS = ['revoke', 'deploy-token', '--confirm', 'old 2026-06', ...BROWSER_ARGS];

  it('lists each pending label without opening a page or making a request', async () => {
    const world = createRevokeWorld({ metadata: ATLASSIAN });

    const result = await run(['revoke', 'deploy-token'], world.effects);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [
        'token old 2026-06  pending revocation in the browser',
        'nothing was revoked; revoke a token in the browser with --confirm <label>, --endpoint, --revoke-selector, --dialog-selector, and --confirm-selector',
        '',
      ].join('\n'),
    });
    expect(world.api.requests).toStrictEqual([]);
    expect(world.devToolsCalls).toStrictEqual([]);
  });

  it('revokes the confirmed label in the browser and removes it from the item', async () => {
    const world = createRevokeWorld({ metadata: ATLASSIAN, page: {} });

    const result = await run([...CONFIRM_ARGS, '--page', 'https://id.atlassian.com/', '--json'], world.effects);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      secret: 'deploy-token',
      issuer: 'Atlassian',
      route: 'browser',
      creatingSecret: null,
      confirmed: 'old 2026-06',
      entries: [
        { createdOn: null, expiresOn: null, id: 'old 2026-06', lastUsedOn: null, name: null, status: 'revoked' },
      ],
      behindConsumers: [],
      removed: true,
      failure: null,
    });
    expect(world.devToolsCalls).toStrictEqual([{ endpoint: ENDPOINT, urlPrefix: 'https://id.atlassian.com/' }]);
    expect(world.pageCalls).toContain('click-confirm');
    expect(readMetadata(world.op, 'deploy-token').pendingRevocation).toBeUndefined();
    expect(world.api.requests).toStrictEqual([]);
  });

  it('refuses a dialog that does not name the label, and keeps the label pending', async () => {
    const world = createRevokeWorld({ metadata: ATLASSIAN, page: { dialog: 'unnamed' } });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(
      'revocation stopped at check-dialog: The dialog does not name "old 2026-06", so it was left open without confirming.',
    );
    expect(world.pageCalls).not.toContain('click-confirm');
    expectUnchanged(world);
  });

  it('names --already-revoked when the revoke control is not on the page', async () => {
    const world = createRevokeWorld({ metadata: ATLASSIAN, page: { revokeTargets: 0 } });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain(
      'revocation stopped at find-revoke: The revoke selector matches 0 elements, and one is expected. When the developer confirms that the issuer no longer lists the token, remove its label with thor-secret revoke deploy-token --confirm "old 2026-06" --already-revoked',
    );
    expectUnchanged(world);
  });

  it('removes a label with --already-revoked without opening a page', async () => {
    const world = createRevokeWorld({ metadata: ATLASSIAN });

    const result = await run(
      ['revoke', 'deploy-token', '--confirm', 'old 2026-06', '--already-revoked'],
      world.effects,
    );

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [
        'token old 2026-06  no longer listed by the issuer',
        'token old 2026-06 is no longer listed; removed it from the tokens pending revocation on deploy-token',
        '',
      ].join('\n'),
    });
    expect(world.devToolsCalls).toStrictEqual([]);
    expect(readMetadata(world.op, 'deploy-token').pendingRevocation).toBeUndefined();
  });

  it('refuses --already-revoked for an issuer with an API', async () => {
    const world = createRevokeWorld();

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old', '--already-revoked'], world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Vercel reports its tokens through its API; revoke without --already-revoked.');
    expectUnchanged(world);
  });

  it('keeps the label pending when the revoke control is still listed after the reload', async () => {
    const world = createRevokeWorld({ metadata: ATLASSIAN, page: { revokeTargetsAfterReload: 1 } });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toContain('revocation stopped at verify:');
    expectUnchanged(world);
  });

  it('exits 3 when the browser cannot be reached', async () => {
    const world = createRevokeWorld({
      metadata: ATLASSIAN,
      page: new DevToolsError('unreachable', 'The browser could not be reached.'),
    });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toContain('revocation stopped at open-page: The browser could not be reached.');
  });

  it('reports a page that --page does not select as a usage error', async () => {
    const world = createRevokeWorld({
      metadata: ATLASSIAN,
      page: new DevToolsError('ambiguous-page', 'Several pages are open.'),
    });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain('Several pages are open. Name the page with --page <url-prefix>.');
  });

  it('exits 3 and says that the token is revoked when the item cannot be updated', async () => {
    const world = createRevokeWorld({
      metadata: ATLASSIAN,
      op: { failures: { 'item edit': { status: 1, stderr: 'rate limited\n' } } },
      page: {},
    });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(3);
    expect(result.stdout).toMatch(
      /^revocation stopped at record: 1Password: .+; it is revoked, and its label is still recorded on "deploy-token"; remove it with thor-secret revoke deploy-token --confirm "old 2026-06" --already-revoked$/m,
    );
  });

  it('names the browser options and the token page for a confirmation without them', async () => {
    const world = createRevokeWorld({ metadata: ATLASSIAN });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'old 2026-06'], world.effects);

    expect(result).toMatchObject({
      exitCode: 1,
      stderr:
        'thor-secret: revoke: Atlassian does not have a revocation API; revoke "old 2026-06" in the browser at https://id.atlassian.com/tokens with --endpoint, --revoke-selector, --dialog-selector, and --confirm-selector\n',
    });
    expect(world.devToolsCalls).toStrictEqual([]);
  });

  it('refuses a confirmation while a consumer is behind, before opening a page', async () => {
    const world = createRevokeWorld({
      consumers: [{ address: GITHUB, record: STALE_RECORD }],
      metadata: ATLASSIAN,
      page: {},
    });

    const result = await run(CONFIRM_ARGS, world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('is behind the current value of "deploy-token"');
    expect(world.devToolsCalls).toStrictEqual([]);
  });

  it('refuses a label that is not pending, before opening a page', async () => {
    const world = createRevokeWorld({ metadata: ATLASSIAN, page: {} });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'other', ...BROWSER_ARGS], world.effects);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('"other" is not pending revocation on "deploy-token"');
    expect(world.devToolsCalls).toStrictEqual([]);
  });

  it('refuses the browser options for an issuer with an API', async () => {
    const world = createRevokeWorld({ page: {} });

    const result = await run(['revoke', 'deploy-token', '--confirm', 'tok_old', ...BROWSER_ARGS], world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(
      "Vercel has a revocation API; revoke without --endpoint and the browser's selectors.",
    );
    expect(world.devToolsCalls).toStrictEqual([]);
    expectUnchanged(world);
  });

  it.each([
    [
      'a selector without --endpoint',
      ['--confirm', 'old 2026-06', '--revoke-selector', 'x'],
      '--revoke-selector revokes in the browser and requires --endpoint.',
    ],
    [
      '--endpoint without --confirm',
      BROWSER_ARGS,
      '--endpoint revokes one token in the browser and requires --confirm <label>.',
    ],
    [
      '--with with --endpoint',
      ['--confirm', 'old 2026-06', '--with', 'admin', ...BROWSER_ARGS],
      '--with authenticates an API and cannot be used with --endpoint.',
    ],
    ['a missing selector', ['--confirm', 'old 2026-06', '--endpoint', ENDPOINT], '--revoke-selector is required.'],
    ['--already-revoked without --confirm', ['--already-revoked'], '--already-revoked requires --confirm <label>.'],
    [
      '--already-revoked with --endpoint',
      ['--confirm', 'old 2026-06', '--already-revoked', ...BROWSER_ARGS],
      '--already-revoked removes a label without a page and cannot be used with --endpoint.',
    ],
  ])('refuses %s before reading the item', async (_case, options, message) => {
    const world = createRevokeWorld({ metadata: ATLASSIAN });

    const result = await run(['revoke', 'deploy-token', ...options], world.effects);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(message);
    expect(world.op.calls).toStrictEqual([]);
  });

  it('documents the browser route in its help', async () => {
    const result = await run(['revoke', '--help'], createHarness().effects);

    for (const option of ['--endpoint', '--revoke-selector', '--dialog-selector', '--confirm-selector']) {
      expect(result.stdout).toContain(option);
    }
    expect(result.stdout).toContain('A dialog that does not name the label is left open without confirming.');
  });
});
