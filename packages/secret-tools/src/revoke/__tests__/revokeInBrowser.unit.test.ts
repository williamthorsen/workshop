import { describe, expect, it } from 'vitest';

import { DevToolsError } from '../../portable/openDevToolsPage.ts';
import { createFakeRevokePage, type FakeRevokePageOptions } from '../../test-utils/createFakeRevokePage.ts';
import { revokeInBrowser } from '../revokeInBrowser.ts';

const SELECTORS = {
  confirmSelector: '[data-testid="confirmation-modal-confirm-button"]',
  dialogSelector: '[role="dialog"]',
  label: 'old 2026-06',
  revokeSelector: '[data-testid="deleteApiToken-old 2026-06"]',
};
const TIMEOUT = 2000;

describe(revokeInBrowser, () => {
  it('clicks the revoke control, confirms the dialog that names the label, and verifies after a reload', async () => {
    const { calls, result } = await revoke({});

    expect(result).toStrictEqual({ clicked: true, confirmed: true, failure: undefined, verified: true });
    expect(calls).toStrictEqual([
      'count-revoke',
      'click-revoke',
      'wait-dialog',
      'count-confirm',
      'click-confirm',
      'wait-close',
      'reload',
      'count-revoke',
      'close',
    ]);
  });

  it('reports a page that could not be opened', async () => {
    const result = await revokeInBrowser({
      ...SELECTORS,
      openPage: () => Promise.reject(new DevToolsError('unreachable', 'The browser could not be reached.')),
      timeoutMilliseconds: TIMEOUT,
    });

    expect(result.failure).toStrictEqual({
      kind: 'unreachable',
      reason: 'The browser could not be reached.',
      step: 'open-page',
    });
  });

  it.each([0, 2])('clicks nothing when the revoke selector matches %i elements', async (revokeTargets) => {
    const { calls, result } = await revoke({ revokeTargets });

    expect(result).toStrictEqual({
      clicked: false,
      confirmed: false,
      failure: {
        reason: `The revoke selector matches ${revokeTargets} elements, and one is expected.`,
        step: 'find-revoke',
      },
      verified: false,
    });
    expect(calls).toStrictEqual(['count-revoke', 'close']);
  });

  it('refuses a dialog that does not name the label, without confirming it', async () => {
    const { calls, result } = await revoke({ dialog: 'unnamed' });

    expect(result).toStrictEqual({
      clicked: true,
      confirmed: false,
      failure: {
        reason: 'The dialog does not name "old 2026-06", so it was left open without confirming.',
        step: 'check-dialog',
      },
      verified: false,
    });
    expect(calls).not.toContain('click-confirm');
  });

  it('reports a dialog that did not appear', async () => {
    const { result } = await revoke({ dialog: 'none' });

    expect(result.failure).toStrictEqual({ reason: 'No dialog appeared within 2 s.', step: 'wait-dialog' });
  });

  it('confirms nothing when the dialog has several confirm controls', async () => {
    const { calls, result } = await revoke({ confirmTargets: 2 });

    expect(result.failure?.step).toBe('confirm');
    expect(result.confirmed).toBe(false);
    expect(calls).not.toContain('click-confirm');
  });

  it('does not reload when the dialog stays open after the confirmation', async () => {
    const { calls, result } = await revoke({ closes: false });

    expect(result).toMatchObject({ clicked: true, confirmed: true, failure: { step: 'wait-close' }, verified: false });
    expect(calls).not.toContain('reload');
  });

  it('fails the verification when the revoke control is still listed after the reload', async () => {
    const { result } = await revoke({ revokeTargetsAfterReload: 1 });

    expect(result).toStrictEqual({
      clicked: true,
      confirmed: true,
      failure: { reason: 'The revoke control is still on the page after the reload.', step: 'verify' },
      verified: false,
    });
  });

  it('reports a reload that failed at the verification, and closes the page', async () => {
    const { calls, result } = await revoke({ reload: 'fail' });

    expect(result.failure).toStrictEqual({ kind: 'timeout', reason: 'The page did not load.', step: 'verify' });
    expect(calls.at(-1)).toBe('close');
  });

  it('reports a page failure at the step that it interrupted', async () => {
    const { result } = await revoke({ failOn: 'wait-dialog' });

    expect(result.failure).toStrictEqual({
      kind: 'timeout',
      reason: 'The browser did not answer wait-dialog.',
      step: 'wait-dialog',
    });
  });
});

// region | Helpers

/** Revokes the test token in a fake page with the options that a test changes. */
async function revoke(options: Omit<FakeRevokePageOptions, keyof typeof SELECTORS | 'timeoutMilliseconds'>) {
  const { calls, page } = createFakeRevokePage({ ...SELECTORS, ...options, timeoutMilliseconds: TIMEOUT });
  const result = await revokeInBrowser({
    ...SELECTORS,
    openPage: () => Promise.resolve(page),
    timeoutMilliseconds: TIMEOUT,
  });

  return { calls, result };
}

// endregion | Helpers
