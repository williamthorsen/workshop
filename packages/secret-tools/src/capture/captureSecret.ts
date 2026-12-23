import { describeError } from '@williamthorsen/toolbelt.errors';
import { SecretStoreError, UnstorableSecretError } from '@williamthorsen/toolbelt.secrets/candidate';

import { fingerprintValue } from '../onepassword/secretConsumers.ts';
import { DevToolsError, type DevToolsErrorKind, type DevToolsPage } from '../portable/openDevToolsPage.ts';
import { buildPageScripts } from './buildPageScripts.ts';

/**
 * Completes a token's creation in a page that an agent prepared and stores the value: checks the store, confirms that
 * the value selector does not yet match any text, clicks the one element that the click selector names, waits for the
 * value, stores it, and reloads the page. The page is reloaded
 * only after the store succeeds, so that a value that could not be stored is still on screen to copy by hand. A
 * failure is returned rather than thrown, with what completed before it; an error that is neither a store's nor the
 * page's propagates.
 */
export async function captureSecret({
  clickSelector,
  openPage,
  store,
  timeoutMilliseconds,
  valueSelector,
}: CaptureOptions): Promise<CaptureResult> {
  const scripts = buildPageScripts({ clickSelector, valueSelector });
  const result: { -readonly [Key in keyof CaptureResult]: CaptureResult[Key] } = {
    clicked: false,
    failure: undefined,
    fingerprint: undefined,
    pageLeft: false,
    stored: false,
    value: undefined,
  };

  try {
    store.probe();
  } catch (error) {
    if (!(error instanceof SecretStoreError)) throw error;

    return { ...result, failure: { reason: describeError(error), step: 'probe' } };
  }

  let page: DevToolsPage;
  try {
    page = await openPage();
  } catch (error) {
    return { ...result, failure: describePageFailure('open-page', error) };
  }

  try {
    let step: CaptureStep = 'find-click';
    let value = '';
    try {
      const count = await page.evaluate(scripts.countClickTargets);
      if (count !== 1) {
        const matches = typeof count === 'number' ? `${count} elements` : 'an unknown number of elements';
        return {
          ...result,
          failure: { reason: `The click selector matches ${matches}, and one is expected.`, step },
        };
      }

      if ((await page.evaluate(scripts.isValueGone)) !== true) {
        return {
          ...result,
          failure: {
            reason:
              'The value selector already matches an element that shows text, so the new token could not be told apart from it.',
            step,
          },
        };
      }

      result.clicked = true;
      if ((await page.evaluate(scripts.click)) !== true) {
        result.clicked = false;
        return { ...result, failure: { reason: 'The element to click is not clickable.', step } };
      }

      step = 'wait-value';
      const found = readFoundValue(
        await page.evaluate(scripts.waitForValue(timeoutMilliseconds), timeoutMilliseconds + WAIT_MARGIN_MILLISECONDS),
      );
      if (found === undefined) {
        const seconds = timeoutMilliseconds / 1000;
        return {
          ...result,
          failure: { reason: `No element that the value selector matches showed a value within ${seconds} s.`, step },
        };
      }
      value = found;
      result.value = found;
      result.fingerprint = `sha256:${fingerprintValue(found)}`;
    } catch (error) {
      return { ...result, failure: describePageFailure(step, error) };
    }

    try {
      store.write(value);
    } catch (error) {
      if (!(error instanceof SecretStoreError || error instanceof UnstorableSecretError)) throw error;

      return { ...result, failure: { reason: describeError(error), step: 'store' } };
    }
    result.stored = true;

    try {
      await page.reload(RELOAD_TIMEOUT_MILLISECONDS);
      if ((await page.evaluate(scripts.isValueGone)) !== true) {
        return { ...result, failure: { reason: 'The page still shows the value after the reload.', step: 'leave' } };
      }
    } catch (error) {
      return { ...result, failure: describePageFailure('leave', error) };
    }
    result.pageLeft = true;

    return result;
  } finally {
    page.close();
  }
}

/** The step of a capture that failed, with a reason that never contains the value. */
export interface CaptureFailure {
  /** The kind of a page failure, which tells a page that the browser lacks from one that it could not reach. */
  readonly kind?: DevToolsErrorKind;
  readonly reason: string;
  readonly step: CaptureStep;
}

/** What a capture acts on. */
export interface CaptureOptions {
  readonly clickSelector: string;
  /** Opens the page that shows the form, which the agent brought to its last step. */
  readonly openPage: () => Promise<DevToolsPage>;
  readonly store: CaptureStore;
  /** How long to wait after the click for the value to appear. */
  readonly timeoutMilliseconds: number;
  readonly valueSelector: string;
}

/** What a capture did, and the value that it read, which only the caller's output guard may read. */
export interface CaptureResult {
  readonly clicked: boolean;
  readonly failure: CaptureFailure | undefined;
  /** `sha256:` and the first 16 hex characters of the value's SHA-256, once the value was read. */
  readonly fingerprint: string | undefined;
  readonly pageLeft: boolean;
  readonly stored: boolean;
  readonly value: string | undefined;
}

/** The steps of a capture, in order. */
export type CaptureStep = 'find-click' | 'leave' | 'open-page' | 'probe' | 'store' | 'wait-value';

/** The store into which a capture writes. */
export interface CaptureStore {
  /** Throws a `SecretStoreError` when the store cannot be reached. */
  readonly probe: () => void;
  readonly write: (value: string) => void;
}

/** How long the reload may take to report its load event. */
export const RELOAD_TIMEOUT_MILLISECONDS = 10_000;

/** How much longer than the page's own wait the request that runs it may take. */
export const WAIT_MARGIN_MILLISECONDS = 5000;

// region | Helpers

/** Describes a failure to reach or drive the page, rethrowing an error that is not the page's. */
function describePageFailure(step: CaptureStep, error: unknown): CaptureFailure {
  if (!(error instanceof DevToolsError)) throw error;

  return { kind: error.kind, reason: error.message, step };
}

/** Reads the value from what the wait script returned, or `undefined` when it did not find one. */
function readFoundValue(reply: unknown): string | undefined {
  if (typeof reply !== 'object' || reply === null || !('found' in reply) || reply.found !== true) return undefined;
  if (!('value' in reply) || typeof reply.value !== 'string' || reply.value === '') return undefined;

  return reply.value;
}

// endregion | Helpers
