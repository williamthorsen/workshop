import vm from 'node:vm';

import { describe, expect, it } from 'vitest';

import { buildRevokeScripts } from '../buildRevokeScripts.ts';

const CONFIRM = '[data-testid="confirm"]';
const DIALOG = '[role="dialog"]';
const LABEL = 'old 2026-06';
const REVOKE = '[data-testid="deleteApiToken-old 2026-06"]';
const SCRIPTS = buildRevokeScripts({
  confirmSelector: CONFIRM,
  dialogSelector: DIALOG,
  label: LABEL,
  pollIntervalMilliseconds: 1,
  revokeSelector: REVOKE,
});

describe(buildRevokeScripts, () => {
  it('embeds the label as a string literal that it cannot end', () => {
    const label = "')); globalThis.escaped = true; (('";
    const scripts = buildRevokeScripts({
      confirmSelector: CONFIRM,
      dialogSelector: DIALOG,
      label,
      revokeSelector: REVOKE,
    });
    const page = createPage({ [DIALOG]: [createElement({ textContent: 'Revoke?' })] });

    expect(evaluateIn(page, scripts.countConfirmTargets)).toBe(0);
    expect('escaped' in page).toBe(false);
  });

  it('counts and clicks the revoke control', () => {
    const control = createElement({});
    const page = createPage({ [REVOKE]: [control] });

    expect(evaluateIn(page, SCRIPTS.countRevokeTargets)).toBe(1);
    expect(evaluateIn(page, SCRIPTS.clickRevoke)).toBe(true);
    expect(control.clicks).toBe(1);
  });

  it('finds a rendered dialog that names the label', async () => {
    const page = createPage({
      [DIALOG]: [createElement({ textContent: `Permanently revoke your API token ${LABEL}?` })],
    });

    await expect(evaluateAsyncIn(page, SCRIPTS.waitForDialog(0))).resolves.toStrictEqual({
      appeared: true,
      named: true,
    });
  });

  it('reports a dialog that does not name the label, and ignores one that is not rendered', async () => {
    const hidden = createElement({ rendered: false, textContent: `Revoke ${LABEL}?` });
    const other = createElement({ textContent: 'Revoke other?' });

    await expect(
      evaluateAsyncIn(createPage({ [DIALOG]: [hidden, other] }), SCRIPTS.waitForDialog(0)),
    ).resolves.toStrictEqual({ appeared: true, named: false });
    await expect(evaluateAsyncIn(createPage({ [DIALOG]: [hidden] }), SCRIPTS.waitForDialog(0))).resolves.toStrictEqual({
      appeared: false,
      named: false,
    });
  });

  it('counts and clicks a confirm control only inside the named dialog', () => {
    const inside = createElement({});
    const outside = createElement({});
    const dialog = createElement({ children: { [CONFIRM]: [inside] }, textContent: `Revoke ${LABEL}?` });
    const page = createPage({ [CONFIRM]: [outside], [DIALOG]: [dialog] });

    expect(evaluateIn(page, SCRIPTS.countConfirmTargets)).toBe(1);
    expect(evaluateIn(page, SCRIPTS.clickConfirm)).toBe(true);
    expect([inside.clicks, outside.clicks]).toStrictEqual([1, 0]);
  });

  it('waits until the named dialog is gone', async () => {
    const dialog = createElement({ textContent: `Revoke ${LABEL}?` });
    const page = createPage({ [DIALOG]: [dialog] });

    await expect(evaluateAsyncIn(page, SCRIPTS.waitForClose(0))).resolves.toStrictEqual({ done: false });

    dialog.rendered = false;
    await expect(evaluateAsyncIn(page, SCRIPTS.waitForClose(0))).resolves.toStrictEqual({ done: true });
  });
});

// region | Helpers

/** Builds an element that records its clicks, with its own text, rendering, and matching descendants. */
function createElement({
  children = {},
  rendered = true,
  textContent = '',
}: {
  children?: Record<string, FakeHtmlElement[]>;
  rendered?: boolean;
  textContent?: string;
}): FakeHtmlElement {
  const element = new FakeHtmlElement(children);
  element.rendered = rendered;
  element.textContent = textContent;

  return element;
}

/** Builds a page whose document returns the elements listed for each selector. */
function createPage(elements: Record<string, FakeHtmlElement[]>): Record<string, unknown> {
  const document = new FakeHtmlElement(elements);

  return { Date, document, HTMLElement: FakeHtmlElement, setTimeout };
}

/**
 * Evaluates an expression that returns a promise in the fake page's context, and copies the settled value into this
 * context, whose prototypes `toStrictEqual` compares.
 */
async function evaluateAsyncIn(page: Record<string, unknown>, expression: string): Promise<unknown> {
  const settled: unknown = await evaluateIn(page, expression);

  return structuredClone(settled);
}

/** Evaluates an expression in a context whose globals are the fake page's, as a browser evaluates it in the page. */
function evaluateIn(page: Record<string, unknown>, expression: string): unknown {
  const value: unknown = vm.runInNewContext(expression, page);

  return value;
}

/** A stand-in for `HTMLElement` that records its clicks and answers queries from a fixed table. */
class FakeHtmlElement {
  clicks = 0;
  rendered = true;
  textContent = '';

  constructor(private readonly descendants: Record<string, FakeHtmlElement[]>) {}

  /** Records a click. */
  click(): void {
    this.clicks += 1;
  }

  /** Returns one rectangle for a rendered element and none otherwise. */
  getClientRects(): object[] {
    return this.rendered ? [{}] : [];
  }

  /** Returns the first descendant that the selector matches. */
  querySelector(selector: string): FakeHtmlElement | null {
    return this.descendants[selector]?.[0] ?? null;
  }

  /** Returns the descendants that the selector matches. */
  querySelectorAll(selector: string): FakeHtmlElement[] {
    return this.descendants[selector] ?? [];
  }
}

// endregion | Helpers
