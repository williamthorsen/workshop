/**
 * Builds the expressions that `capture` evaluates in the issuer's page. Each selector is embedded as a JSON string
 * literal, so that a selector cannot end its string and run as code. An element's value is its `value` when that is a
 * non-empty string, such as an input's, and its trimmed text otherwise.
 */
export function buildPageScripts({
  clickSelector,
  pollIntervalMilliseconds = 250,
  valueSelector,
}: PageScriptOptions): PageScripts {
  const click = JSON.stringify(clickSelector);
  const value = JSON.stringify(valueSelector);
  const readValues = `[...document.querySelectorAll(${value})].map((element) => typeof element.value === 'string' && element.value !== '' ? element.value : (element.textContent ?? '').trim())`;

  return {
    click: `(() => { const element = document.querySelector(${click}); if (!(element instanceof HTMLElement)) return false; element.click(); return true; })()`,
    countClickTargets: `document.querySelectorAll(${click}).length`,
    isValueGone: `${readValues}.every((text) => text === '')`,
    waitForValue: (timeoutMilliseconds) =>
      `(async () => { const deadline = Date.now() + ${timeoutMilliseconds}; for (;;) { const found = ${readValues}.find((text) => text !== ''); if (found !== undefined) return { found: true, value: found }; if (Date.now() >= deadline) return { found: false }; await new Promise((resolve) => setTimeout(resolve, ${pollIntervalMilliseconds})); } })()`,
  };
}

/** The selectors that the scripts act on, and how often the wait for the value polls. */
export interface PageScriptOptions {
  readonly clickSelector: string;
  readonly pollIntervalMilliseconds?: number;
  readonly valueSelector: string;
}

/** The expressions that `capture` evaluates, in the order in which it evaluates them. */
export interface PageScripts {
  /** Clicks the one element that the click selector matches, returning whether it found an element to click. */
  readonly click: string;
  /** Returns how many elements the click selector matches. */
  readonly countClickTargets: string;
  /** Returns whether every element that the value selector matches is empty, which holds when none matches. */
  readonly isValueGone: string;
  /**
   * Polls inside the page until an element that the value selector matches shows a value, returning
   * `{ found: true, value }` with the first one, or `{ found: false }` once the time is up.
   */
  readonly waitForValue: (timeoutMilliseconds: number) => string;
}
