import { SecretStoreError, UnstorableSecretError } from '@williamthorsen/toolbelt.secrets/candidate';
import { describe, expect, it } from 'vitest';

import { DevToolsError } from '../../portable/openDevToolsPage.ts';
import { createFakePage, type FakePageOptions } from '../../test-utils/createFakePage.ts';
import { captureSecret, type CaptureStore } from '../captureSecret.ts';

const SELECTORS = { clickSelector: '[data-testid="submitLabel"]', valueSelector: '[data-testid="apiTokenField"]' };
const TIMEOUT_MILLISECONDS = 1000;
const VALUE = 'ATATT-token-value-0123456789';

describe(captureSecret, () => {
  it('clicks, reads the value, stores it, and then reloads the page', async () => {
    const { calls, page, result, writes } = await capture({ shownValue: VALUE });

    expect(result).toStrictEqual({
      clicked: true,
      failure: undefined,
      fingerprint: expect.stringMatching(/^sha256:[0-9a-f]{16}$/),
      pageLeft: true,
      stored: true,
      value: VALUE,
    });
    expect(writes).toStrictEqual([VALUE]);
    expect(calls).toStrictEqual(['count', 'gone', 'click', 'wait', 'reload', 'gone', 'close']);
    expect(page.url).toBe('https://id.example.com/tokens');
  });

  it('does not open the page when the store cannot be reached', async () => {
    const { calls, result } = await capture(
      { shownValue: VALUE },
      {
        probe: () => {
          throw new SecretStoreError('1Password: The vault "Ops" does not exist.');
        },
      },
    );

    expect(result.failure).toStrictEqual({ reason: '1Password: The vault "Ops" does not exist.', step: 'probe' });
    expect(result.clicked).toBe(false);
    expect(calls).toStrictEqual([]);
  });

  it('does not click when the click selector does not match exactly one element', async () => {
    const { calls, result } = await capture({ clickTargets: 2, shownValue: VALUE });

    expect(result.failure).toStrictEqual({
      reason: 'The click selector matches 2 elements, and one is expected.',
      step: 'find-click',
    });
    expect(result.clicked).toBe(false);
    expect(calls).toStrictEqual(['count', 'close']);
  });

  it('does not click when the value selector already matches an element that shows text', async () => {
    const { calls, result, writes } = await capture({ shownValue: VALUE, valueBeforeClick: 'my-token-label' });

    expect(result.failure).toStrictEqual({
      reason:
        'The value selector already matches an element that shows text, so the new token could not be told apart from it.',
      step: 'find-click',
    });
    expect(result.clicked).toBe(false);
    expect(writes).toStrictEqual([]);
    expect(calls).toStrictEqual(['count', 'gone', 'close']);
  });

  it('reports a page that cannot be opened', async () => {
    const result = await captureSecret({
      ...SELECTORS,
      openPage: () => Promise.reject(new DevToolsError('ambiguous-page', 'The browser has 2 open pages.')),
      store: createStore().store,
      timeoutMilliseconds: TIMEOUT_MILLISECONDS,
    });

    expect(result.failure).toStrictEqual({
      kind: 'ambiguous-page',
      reason: 'The browser has 2 open pages.',
      step: 'open-page',
    });
  });

  it('keeps the page and stores nothing when the value does not appear', async () => {
    const { calls, result, writes } = await capture({});

    expect(result).toMatchObject({ clicked: true, pageLeft: false, stored: false, value: undefined });
    expect(result.failure).toStrictEqual({
      reason: 'No element that the value selector matches showed a value within 1 s.',
      step: 'wait-value',
    });
    expect(writes).toStrictEqual([]);
    expect(calls).toStrictEqual(['count', 'gone', 'click', 'wait', 'close']);
  });

  it('keeps the page when the store fails after the click', async () => {
    const { calls, result } = await capture(
      { shownValue: VALUE },
      {
        write: () => {
          throw new UnstorableSecretError('The secret is too long for the keychain.');
        },
      },
    );

    expect(result).toMatchObject({ clicked: true, pageLeft: false, stored: false });
    expect(result.failure).toStrictEqual({ reason: 'The secret is too long for the keychain.', step: 'store' });
    expect(calls).not.toContain('reload');
  });

  it('reports a stored value whose page could not be reloaded', async () => {
    const { result } = await capture({ reload: 'fail', shownValue: VALUE });

    expect(result).toMatchObject({ pageLeft: false, stored: true });
    expect(result.failure).toStrictEqual({ kind: 'timeout', reason: 'The page did not load.', step: 'leave' });
  });

  it('reports a page that still shows the value after the reload', async () => {
    const { result } = await capture({ shownValue: VALUE, valueAfterReload: VALUE });

    expect(result).toMatchObject({ pageLeft: false, stored: true });
    expect(result.failure).toStrictEqual({ reason: 'The page still shows the value after the reload.', step: 'leave' });
  });

  it('reports a request that the page does not answer as a failure of its step', async () => {
    const { result } = await capture({ failOn: 'wait', shownValue: VALUE });

    expect(result).toMatchObject({ clicked: true, stored: false });
    expect(result.failure).toMatchObject({ kind: 'timeout', step: 'wait-value' });
  });

  it('propagates an error that is neither the store’s nor the page’s', async () => {
    const failure = capture(
      { shownValue: VALUE },
      {
        write: () => {
          throw new TypeError('A bug in the writer.');
        },
      },
    );

    await expect(failure).rejects.toThrow('A bug in the writer.');
  });
});

// region | Helpers

/** Runs a capture against a fake page and a store that records its writes. */
async function capture(
  pageOptions: Omit<FakePageOptions, 'clickSelector' | 'timeoutMilliseconds' | 'valueSelector'>,
  storeOverrides: Partial<CaptureStore> = {},
) {
  const { calls, page } = createFakePage({ ...SELECTORS, ...pageOptions, timeoutMilliseconds: TIMEOUT_MILLISECONDS });
  const { store, writes } = createStore(storeOverrides);
  const result = await captureSecret({
    ...SELECTORS,
    openPage: () => Promise.resolve(page),
    store,
    timeoutMilliseconds: TIMEOUT_MILLISECONDS,
  });

  return { calls, page, result, writes };
}

/** Builds a store that records each value written to it. */
function createStore(overrides: Partial<CaptureStore> = {}): { store: CaptureStore; writes: string[] } {
  const writes: string[] = [];

  return {
    store: {
      probe: () => undefined,
      write: (value) => {
        writes.push(value);
      },
      ...overrides,
    },
    writes,
  };
}

// endregion | Helpers
