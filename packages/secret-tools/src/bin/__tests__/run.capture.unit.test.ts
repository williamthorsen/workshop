import { SecretStoreError, type WritableSecretStore } from '@williamthorsen/toolbelt.secrets/candidate';
import { describe, expect, it } from 'vitest';

import type { UserConfigResult } from '../../config/readUserConfig.ts';
import { DevToolsError } from '../../portable/openDevToolsPage.ts';
import { createFakePage, type FakePageOptions } from '../../test-utils/createFakePage.ts';
import { run, type RunEffects } from '../run.ts';
import { createHarness, HARNESS_CONFIG_PATH } from '../test-utils/createHarness.ts';

const CLICK = '[data-testid="submitLabel"]';
const ENDPOINT = 'http://127.0.0.1:19400';
const VALUE = 'ATATT3xFfGF0-captured-token-value';
const SELECTOR_ARGS = ['--click-selector', CLICK, '--value-selector', '[data-testid="apiTokenField"]'];
const ARGS = ['capture', 'atlassian-api-token', '--endpoint', ENDPOINT, ...SELECTOR_ARGS, '--timeout', '2'];

const ONEPASSWORD_CONFIG: UserConfigResult = {
  ok: true,
  config: { backend: '1password', leadDays: 14, vault: 'work' },
  path: HARNESS_CONFIG_PATH,
};

describe('capture', () => {
  it('stores the value, reloads the page, and prints only its fingerprint', async () => {
    const { calls, harness, result } = await capture(ARGS, { shownValue: VALUE });

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toMatch(
      /^thor-secret capture: stored "atlassian-api-token" \(sha256:[0-9a-f]{16}\) and reloaded the page\n$/,
    );
    expect(result.stderr).toBe('');
    expect(harness.secrets.get('default||atlassian-api-token')).toBe(VALUE);
    expect(harness.state.devToolsCalls).toStrictEqual([{ endpoint: ENDPOINT }]);
    expect(calls).toStrictEqual(['count', 'gone', 'click', 'wait', 'reload', 'gone', 'close']);
  });

  it('opens the page that --page selects', async () => {
    const { harness } = await capture([...ARGS, '--page', 'https://id.atlassian.com/'], { shownValue: VALUE });

    expect(harness.state.devToolsCalls).toStrictEqual([{ endpoint: ENDPOINT, urlPrefix: 'https://id.atlassian.com/' }]);
  });

  it('prints the outcome as JSON under --json', async () => {
    const { result } = await capture([...ARGS, '--json'], { shownValue: VALUE });
    const document: unknown = JSON.parse(result.stdout);

    expect(result.exitCode).toBe(0);
    expect(document).toStrictEqual({
      clicked: true,
      failure: null,
      fingerprint: expect.stringMatching(/^sha256:[0-9a-f]{16}$/),
      pageLeft: true,
      secret: 'atlassian-api-token',
      stored: true,
    });
  });

  it('stores the metadata on the 1password backend', async () => {
    const { harness, result } = await capture(
      [...ARGS, '--expires', '2027-01-15', '--issuer', 'Atlassian', '--username', 'me@example.com'],
      { shownValue: VALUE },
      { config: ONEPASSWORD_CONFIG },
    );

    expect(result.exitCode).toBe(0);
    expect(harness.state.metadataWrites).toStrictEqual([
      {
        metadata: { expiresOn: '2027-01-15', issuer: 'Atlassian', username: 'me@example.com' },
        query: { account: undefined, service: 'atlassian-api-token' },
      },
    ]);
  });

  describe('with --label', () => {
    const KEY = 'vault:work||atlassian-api-token';

    it("records the new label and adds the old token's label to the entries pending revocation", async () => {
      const { harness, result } = await capture(
        [...ARGS, '--label', 'new 2026-12'],
        { shownValue: VALUE },
        {
          config: ONEPASSWORD_CONFIG,
          stored: { [KEY]: 'old-value' },
          storedMetadata: { [KEY]: { issuer: 'Atlassian', pendingRevocation: 'older', tokenLabel: 'old 2026-06' } },
        },
      );

      expect(result.exitCode).toBe(0);
      expect(harness.secrets.get(KEY)).toBe(VALUE);
      expect(harness.state.metadataWrites.map(({ metadata }) => metadata)).toStrictEqual([
        { pendingRevocation: 'older,old 2026-06', tokenLabel: 'new 2026-12' },
      ]);
    });

    it('records the label of a new secret without anything pending revocation', async () => {
      const { harness, result } = await capture(
        [...ARGS, '--label', 'new 2026-12', '--issuer', 'Atlassian'],
        { shownValue: VALUE },
        { config: ONEPASSWORD_CONFIG },
      );

      expect(result.exitCode).toBe(0);
      expect(harness.state.metadataWrites.map(({ metadata }) => metadata)).toStrictEqual([
        { issuer: 'Atlassian', tokenLabel: 'new 2026-12' },
      ]);
    });

    it('refuses a capture without --label over an item that records a label, before the page opens', async () => {
      const { calls, result } = await capture(
        ARGS,
        { shownValue: VALUE },
        {
          config: ONEPASSWORD_CONFIG,
          stored: { [KEY]: 'old-value' },
          storedMetadata: { [KEY]: { tokenLabel: 'old' } },
        },
      );

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(
        '"atlassian-api-token" records "old" as its token\'s label; name the new token with --label <label>.',
      );
      expect(calls).toStrictEqual([]);
    });

    it('refuses the label that the item already records, before the page opens', async () => {
      const { calls, harness, result } = await capture(
        [...ARGS, '--label', 'same'],
        { shownValue: VALUE },
        {
          config: ONEPASSWORD_CONFIG,
          stored: { [KEY]: 'old-value' },
          storedMetadata: { [KEY]: { tokenLabel: 'same' } },
        },
      );

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain('"atlassian-api-token" already records "same" as its token\'s label');
      expect(calls).toStrictEqual([]);
      expect(harness.secrets.get(KEY)).toBe('old-value');
    });

    it.each([
      ['on the keychain backend', ['--label', 'new'], {}, '--label, --renewal-url'],
      ['with a comma', ['--label', 'a,b'], { config: ONEPASSWORD_CONFIG }, '--label accepts a label without a comma'],
      ['when blank', ['--label', ' '], { config: ONEPASSWORD_CONFIG }, '--label is empty.'],
    ])('refuses a label %s before the page opens', async (_case, options, harnessOptions, message) => {
      const { calls, result } = await capture([...ARGS, ...options], { shownValue: VALUE }, harnessOptions);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(message);
      expect(calls).toStrictEqual([]);
    });
  });

  describe('before the click', () => {
    it('does not open the page when the store cannot be reached', async () => {
      const { calls, harness, result } = await capture(
        ARGS,
        { shownValue: VALUE },
        { failure: 'The keychain is locked.' },
      );

      expect(result.exitCode).toBe(3);
      expect(result.stderr).toBe('thor-secret: The keychain is locked.\n');
      expect(harness.state.devToolsCalls).toStrictEqual([]);
      expect(calls).toStrictEqual([]);
    });

    it('refuses metadata on the keychain backend without opening the page', async () => {
      const { harness, result } = await capture([...ARGS, '--issuer', 'Atlassian'], { shownValue: VALUE });

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain('require the 1password backend');
      expect(harness.state.devToolsCalls).toStrictEqual([]);
    });

    it.each([
      [['capture', 'token', '--endpoint', ENDPOINT, '--value-selector', 'input'], '--click-selector is required.'],
      [['capture', 'token', ...SELECTOR_ARGS], '--endpoint is required.'],
      [['capture', 'token', '--endpoint', 'localhost:9222', ...SELECTOR_ARGS], '--endpoint accepts'],
      [[...ARGS, '--timeout', '0'], '--timeout accepts a positive number of seconds'],
    ])('refuses %j', async (args, message) => {
      const { harness, result } = await capture(args, { shownValue: VALUE });

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(message);
      expect(harness.state.devToolsCalls).toStrictEqual([]);
    });

    it('refuses a browser whose pages do not select one, naming --page', async () => {
      const harness = createHarness({ page: new DevToolsError('ambiguous-page', 'The browser has 2 open pages.') });

      const result = await run(ARGS, harness.effects);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain('The browser has 2 open pages. Name the page with --page <url-prefix>.');
    });

    it('reports a browser that cannot be reached', async () => {
      const harness = createHarness({
        page: new DevToolsError('unreachable', 'The DevTools endpoint did not answer.'),
      });

      const result = await run(ARGS, harness.effects);

      expect(result.exitCode).toBe(3);
      expect(result.stderr).toBe(
        'thor-secret capture: the browser could not be reached, so nothing was clicked: The DevTools endpoint did not answer.\n',
      );
    });

    it('does not click when the click selector does not match one element', async () => {
      const { calls, result } = await capture(ARGS, { clickTargets: 0, shownValue: VALUE });

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(
        'thor-secret capture: nothing was clicked: The click selector matches 0 elements, and one is expected.\n',
      );
      expect(calls).not.toContain('click');
    });
  });

  describe('after the click', () => {
    it('keeps the page when the store fails, withholding the value from the report', async () => {
      const { calls, result } = await capture([...ARGS, '--json'], { shownValue: VALUE }, {}, (effects) => ({
        ...effects,
        createStore: (selection) => failWrites(effects.createStore(selection)),
      }));

      expect(result.exitCode).toBe(3);
      expect(calls).not.toContain('reload');
      expect(result.stderr).toBe(
        'thor-secret capture: the token was created and not stored: The backend refused (withheld). The page still shows the value: Copy it from the browser by hand into `thor-secret set`. Do not let an agent read the page.\n',
      );
      expect(JSON.parse(result.stdout)).toMatchObject({
        clicked: true,
        failure: { reason: 'The backend refused (withheld).', step: 'store' },
        pageLeft: false,
        stored: false,
      });
      expect(`${result.stdout}${result.stderr}`).not.toContain(VALUE);
    });

    it('leaves the page as it is when the value does not appear', async () => {
      const { calls, harness, result } = await capture(ARGS, {});

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(
        'thor-secret capture: the click was made, and the value was not read: No element that the value selector matches showed a value within 2 s. The page is left as it is and may show a new token. Do not let an agent read the page.\n',
      );
      expect(harness.secrets.size).toBe(0);
      expect(calls).not.toContain('reload');
    });

    it('reports a stored value whose page could not be reloaded', async () => {
      const { result } = await capture(ARGS, { reload: 'fail', shownValue: VALUE });

      expect(result.exitCode).toBe(1);
      expect(result.stdout).toBe('');
      expect(result.stderr).toMatch(
        /^thor-secret capture: stored "atlassian-api-token" \(sha256:[0-9a-f]{16}\), and the page could not be reloaded: The page did not load\. Reload it by hand, and until then do not let an agent read the page\.\n$/,
      );
    });
  });
});

// region | Helpers

/** Runs `capture` against a fake page and the harness, optionally replacing some of its effects. */
async function capture(
  args: string[],
  pageOptions: Omit<FakePageOptions, 'clickSelector' | 'timeoutMilliseconds' | 'valueSelector'>,
  harnessOptions: Parameters<typeof createHarness>[0] = {},
  adjustEffects: (effects: RunEffects) => RunEffects = (effects) => effects,
) {
  const { calls, page } = createFakePage({
    clickSelector: CLICK,
    timeoutMilliseconds: 2000,
    valueSelector: '[data-testid="apiTokenField"]',
    ...pageOptions,
  });
  const harness = createHarness({ ...harnessOptions, page });
  const result = await run(args, adjustEffects(harness.effects));

  return { calls, harness, result };
}

/** Wraps a store so that every write fails with a message that echoes the value written. */
function failWrites(store: WritableSecretStore): WritableSecretStore {
  return {
    ...store,
    setSecret: (_query, secret) => {
      throw new SecretStoreError(`The backend refused ${secret}.`);
    },
  };
}

// endregion | Helpers
