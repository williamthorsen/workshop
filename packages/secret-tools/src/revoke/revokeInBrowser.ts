import { isRecord } from '@williamthorsen/toolbelt.objects';

import { RELOAD_TIMEOUT_MILLISECONDS, WAIT_MARGIN_MILLISECONDS } from '../capture/captureSecret.ts';
import { DevToolsError, type DevToolsErrorKind, type DevToolsPage } from '../portable/openDevToolsPage.ts';
import { buildRevokeScripts } from './buildRevokeScripts.ts';

/**
 * Revokes one token in an issuer's page: clicks the one control that the revoke selector matches, confirms only a
 * dialog whose text names the label, waits for the dialog to close, reloads the page, and checks that the control is
 * gone. A failure is returned rather than thrown, with what completed before it; an error that is not the page's
 * propagates. The page's text never leaves it.
 */
export async function revokeInBrowser({
  confirmSelector,
  dialogSelector,
  label,
  openPage,
  revokeSelector,
  timeoutMilliseconds,
}: RevokeInBrowserOptions): Promise<RevokeInBrowserResult> {
  const scripts = buildRevokeScripts({ confirmSelector, dialogSelector, label, revokeSelector });
  const result: { -readonly [Key in keyof RevokeInBrowserResult]: RevokeInBrowserResult[Key] } = {
    clicked: false,
    confirmed: false,
    failure: undefined,
    verified: false,
  };
  const waitTimeout = timeoutMilliseconds + WAIT_MARGIN_MILLISECONDS;
  const seconds = timeoutMilliseconds / 1000;

  let page: DevToolsPage;
  try {
    page = await openPage();
  } catch (error) {
    return { ...result, failure: describePageFailure('open-page', error) };
  }

  let step: RevokeInBrowserStep = 'find-revoke';
  try {
    const count = await page.evaluate(scripts.countRevokeTargets);
    if (count !== 1) {
      return { ...result, failure: { reason: describeMatchCount('The revoke selector', count), step } };
    }
    if ((await page.evaluate(scripts.clickRevoke)) !== true) {
      return { ...result, failure: { reason: 'The revoke control is not clickable.', step } };
    }
    result.clicked = true;

    step = 'wait-dialog';
    const dialog = await page.evaluate(scripts.waitForDialog(timeoutMilliseconds), waitTimeout);
    if (!readFlag(dialog, 'named')) {
      if (readFlag(dialog, 'appeared')) {
        return {
          ...result,
          failure: {
            reason: `The dialog does not name "${label}", so it was left open without confirming.`,
            step: 'check-dialog',
          },
        };
      }
      return { ...result, failure: { reason: `No dialog appeared within ${seconds} s.`, step } };
    }

    step = 'confirm';
    const confirmCount = await page.evaluate(scripts.countConfirmTargets);
    if (confirmCount !== 1) {
      const reason = `${describeMatchCount('Inside the dialog, the confirm selector', confirmCount)} The dialog was left open.`;
      return { ...result, failure: { reason, step } };
    }
    if ((await page.evaluate(scripts.clickConfirm)) !== true) {
      return { ...result, failure: { reason: 'The confirm control is not clickable.', step } };
    }
    result.confirmed = true;

    step = 'wait-close';
    if (!readFlag(await page.evaluate(scripts.waitForClose(timeoutMilliseconds), waitTimeout), 'done')) {
      return {
        ...result,
        failure: {
          reason: `The dialog did not close within ${seconds} s of the confirmation, so the token may be revoked; the page was not reloaded to check.`,
          step,
        },
      };
    }

    step = 'verify';
    await page.reload(RELOAD_TIMEOUT_MILLISECONDS);
    const remaining = await page.evaluate(scripts.countRevokeTargets);
    if (remaining !== 0) {
      return {
        ...result,
        failure: { reason: 'The revoke control is still on the page after the reload.', step },
      };
    }
    result.verified = true;

    return result;
  } catch (error) {
    return { ...result, failure: describePageFailure(step, error) };
  } finally {
    page.close();
  }
}

/** The step of a revocation in the browser that failed, with a reason that never quotes the page. */
export interface RevokeInBrowserFailure {
  /** The kind of a page failure, which tells a page that the browser lacks from one that it could not reach. */
  readonly kind?: DevToolsErrorKind;
  readonly reason: string;
  readonly step: RevokeInBrowserStep;
}

/** What a revocation in the browser acts on. */
export interface RevokeInBrowserOptions {
  /** Matched inside the dialog. */
  readonly confirmSelector: string;
  readonly dialogSelector: string;
  /** The label of the token to revoke, which the dialog must name. */
  readonly label: string;
  /** Opens the page that lists the issuer's tokens. */
  readonly openPage: () => Promise<DevToolsPage>;
  readonly revokeSelector: string;
  /** How long each wait, for the dialog and for its close, may take. */
  readonly timeoutMilliseconds: number;
}

/** What a revocation in the browser did. */
export interface RevokeInBrowserResult {
  readonly clicked: boolean;
  readonly confirmed: boolean;
  readonly failure: RevokeInBrowserFailure | undefined;
  /** Whether the revoke control was gone after the reload. */
  readonly verified: boolean;
}

/** The steps of a revocation in the browser, in order; `check-dialog` stands in for `wait-dialog` when it fails. */
export type RevokeInBrowserStep =
  'check-dialog' | 'confirm' | 'find-revoke' | 'open-page' | 'verify' | 'wait-close' | 'wait-dialog';

// region | Helpers

/** Describes how many elements a selector matched, when one is expected. */
function describeMatchCount(subject: string, count: unknown): string {
  const matches = typeof count === 'number' ? `${count} elements` : 'an unknown number of elements';

  return `${subject} matches ${matches}, and one is expected.`;
}

/** Describes a failure to reach or drive the page, rethrowing an error that is not the page's. */
function describePageFailure(step: RevokeInBrowserStep, error: unknown): RevokeInBrowserFailure {
  if (!(error instanceof DevToolsError)) throw error;

  return { kind: error.kind, reason: error.message, step };
}

/** Returns whether what a script returned is an object whose `key` is `true`. */
function readFlag(reply: unknown, key: string): boolean {
  return isRecord(reply) && reply[key] === true;
}

// endregion | Helpers
