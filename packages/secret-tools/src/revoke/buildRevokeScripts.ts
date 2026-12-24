/**
 * Builds the expressions that `revoke` evaluates in the issuer's page. Each selector and the label are embedded as JSON
 * string literals, so that neither can end its string and run as code. The dialog that the scripts act on is the first
 * rendered element that the dialog selector matches whose text contains the label, and none of the scripts returns
 * any of the page's text.
 */
export function buildRevokeScripts({
  confirmSelector,
  dialogSelector,
  label,
  pollIntervalMilliseconds = 250,
  revokeSelector,
}: RevokeScriptOptions): RevokeScripts {
  const revoke = JSON.stringify(revokeSelector);
  const confirm = JSON.stringify(confirmSelector);
  const dialogs = `[...document.querySelectorAll(${JSON.stringify(dialogSelector)})].filter((element) => element.getClientRects().length > 0)`;
  const namedDialog = `${dialogs}.find((element) => (element.textContent ?? '').includes(${JSON.stringify(label)}))`;

  return {
    clickConfirm: `(() => { const dialog = ${namedDialog}; const element = dialog?.querySelector(${confirm}); if (!(element instanceof HTMLElement)) return false; element.click(); return true; })()`,
    clickRevoke: `(() => { const element = document.querySelector(${revoke}); if (!(element instanceof HTMLElement)) return false; element.click(); return true; })()`,
    countConfirmTargets: `(${namedDialog})?.querySelectorAll(${confirm}).length ?? 0`,
    countRevokeTargets: `document.querySelectorAll(${revoke}).length`,
    waitForClose: (timeoutMilliseconds) =>
      buildPoll({
        done: `${namedDialog} === undefined`,
        intervalMilliseconds: pollIntervalMilliseconds,
        onDone: '{ done: true }',
        onTimeout: '{ done: false }',
        timeoutMilliseconds,
      }),
    waitForDialog: (timeoutMilliseconds) =>
      buildPoll({
        done: `${namedDialog} !== undefined`,
        intervalMilliseconds: pollIntervalMilliseconds,
        onDone: '{ appeared: true, named: true }',
        onTimeout: `{ appeared: ${dialogs}.length > 0, named: false }`,
        timeoutMilliseconds,
      }),
  };
}

/** The selectors and the label that the scripts act on, and how often a wait polls. */
export interface RevokeScriptOptions {
  /** Matched inside the dialog, so that a matching element elsewhere in the page is never clicked. */
  readonly confirmSelector: string;
  readonly dialogSelector: string;
  /** The label of the token to revoke, which the dialog's text must contain. */
  readonly label: string;
  readonly pollIntervalMilliseconds?: number;
  readonly revokeSelector: string;
}

/** The expressions that `revoke` evaluates, in the order in which it evaluates them. */
export interface RevokeScripts {
  /** Clicks the first element inside the dialog that the confirm selector matches, returning whether it found one. */
  readonly clickConfirm: string;
  /** Clicks the element that the revoke selector matches, returning whether it found one. */
  readonly clickRevoke: string;
  /** Returns how many elements inside the dialog the confirm selector matches, or 0 without the dialog. */
  readonly countConfirmTargets: string;
  /** Returns how many elements the revoke selector matches. */
  readonly countRevokeTargets: string;
  /** Polls until the dialog is gone, returning `{ done: true }`, or `{ done: false }` once the time is up. */
  readonly waitForClose: (timeoutMilliseconds: number) => string;
  /**
   * Polls until the dialog appears, returning `{ appeared: true, named: true }`, or once the time is up whether a
   * rendered dialog that does not name the label appeared, with `named: false`.
   */
  readonly waitForDialog: (timeoutMilliseconds: number) => string;
}

// region | Helpers

/** Builds an expression that polls inside the page until a condition holds or the time is up. */
function buildPoll({ done, intervalMilliseconds, onDone, onTimeout, timeoutMilliseconds }: PollOptions): string {
  return `(async () => { const deadline = Date.now() + ${timeoutMilliseconds}; for (;;) { if (${done}) return ${onDone}; if (Date.now() >= deadline) return ${onTimeout}; await new Promise((resolve) => setTimeout(resolve, ${intervalMilliseconds})); } })()`;
}

/** The condition of a poll, the expressions that it returns, and its timing. */
interface PollOptions {
  readonly done: string;
  readonly intervalMilliseconds: number;
  readonly onDone: string;
  readonly onTimeout: string;
  readonly timeoutMilliseconds: number;
}

// endregion | Helpers
