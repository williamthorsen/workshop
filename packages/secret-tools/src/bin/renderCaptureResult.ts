import type { CaptureResult } from '../capture/captureSecret.ts';

/** Renders a capture as one JSON document, with `null` for a fingerprint or a failure that it does not have. */
export function renderCaptureJson({ result, secret }: CaptureReport): string {
  const document = {
    secret,
    clicked: result.clicked,
    stored: result.stored,
    pageLeft: result.pageLeft,
    fingerprint: result.fingerprint ?? null,
    failure: result.failure === undefined ? null : { step: result.failure.step, reason: result.failure.reason },
  };

  return `${JSON.stringify(document, undefined, 2)}\n`;
}

/** Renders a successful capture as the line that names the secret and the value's fingerprint. */
export function renderCaptureSuccess({ result, secret }: CaptureReport): string {
  return `stored "${secret}" (${result.fingerprint ?? 'no fingerprint'}) and reloaded the page\n`;
}

/**
 * Renders a failed capture as one message that names the step that failed and what completed before it, and, once
 * the click may have created a token, what the page still shows and what a person must do about it.
 */
export function renderCaptureFailure({ result, secret }: CaptureReport): string {
  const { failure } = result;
  if (failure === undefined) return '';

  const reason = endSentence(failure.reason);
  switch (failure.step) {
    case 'probe':
      return `the store could not be reached, so nothing was clicked: ${reason}`;
    case 'open-page':
      return `the browser could not be reached, so nothing was clicked: ${reason}`;
    case 'find-click':
      return result.clicked
        ? `the click was sent, and the browser did not confirm it: ${reason} The page is left as it is and may show a new token. ${KEEP_AWAY}`
        : `nothing was clicked: ${reason}`;
    case 'wait-value':
      return `the click was made, and the value was not read: ${reason} The page is left as it is and may show a new token. ${KEEP_AWAY}`;
    case 'store':
      return `the token was created and not stored: ${reason} The page still shows the value: Copy it from the browser by hand into \`thor-secret set\`. ${KEEP_AWAY}`;
    case 'leave':
      return `stored "${secret}" (${result.fingerprint ?? 'no fingerprint'}), and the page could not be reloaded: ${reason} Reload it by hand, and until then do not let an agent read the page.`;
  }
}

/** A capture and the secret that it names, as the renderers read them. */
export interface CaptureReport {
  readonly result: CaptureResult;
  /** The item's title, which names the secret as `<service>[:<account>]`. */
  readonly secret: string;
}

// region | Helpers

/** The instruction that keeps an agent's tools away from a page that may show a value. */
const KEEP_AWAY = 'Do not let an agent read the page.';

/** Ends a reason with a period, so that a sentence can follow it. */
function endSentence(reason: string): string {
  const trimmed = reason.trim();

  return /[.!?]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

// endregion | Helpers
