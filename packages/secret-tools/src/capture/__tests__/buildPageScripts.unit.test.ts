import vm from 'node:vm';

import { describe, expect, it } from 'vitest';

import { buildPageScripts } from '../buildPageScripts.ts';

const CLICK = '[data-testid="submitLabel"]';
const VALUE = '[data-testid="apiTokenField"]';

describe(buildPageScripts, () => {
  it('embeds a selector as a string literal that it cannot end', () => {
    const selector = '"]); globalThis.escaped = true; (["';
    const { page, queried } = createPage({});

    evaluateIn(page, buildPageScripts({ clickSelector: selector, valueSelector: VALUE }).countClickTargets);

    expect(queried).toStrictEqual([selector]);
    expect('escaped' in page).toBe(false);
  });

  it('counts the elements that the click selector matches', () => {
    const { page } = createPage({ [CLICK]: [createElement({}), createElement({})] });

    expect(evaluateIn(page, buildScripts().countClickTargets)).toBe(2);
  });

  it('clicks the element that the click selector matches', () => {
    const button = createElement({});
    const { page } = createPage({ [CLICK]: [button] });

    expect(evaluateIn(page, buildScripts().click)).toBe(true);
    expect(button.clicks).toBe(1);
  });

  it('reports that it clicked nothing when the selector matches nothing', () => {
    const { page } = createPage({});

    expect(evaluateIn(page, buildScripts().click)).toBe(false);
  });

  it('reads an input value in preference to text, and trimmed text otherwise', async () => {
    const field = createElement({ textContent: 'label', value: 'ATATT-value' });
    const { page } = createPage({ [VALUE]: [field] });

    await expect(evaluateAsyncIn(page, buildScripts().waitForValue(0))).resolves.toStrictEqual({
      found: true,
      value: 'ATATT-value',
    });

    const text = createElement({ textContent: '  ghp_value \n' });
    const { page: textPage } = createPage({ [VALUE]: [text] });

    await expect(evaluateAsyncIn(textPage, buildScripts().waitForValue(0))).resolves.toStrictEqual({
      found: true,
      value: 'ghp_value',
    });
  });

  it('polls until a value appears', async () => {
    const field = createElement({ value: '' });
    const { page } = createPage({ [VALUE]: [field] });
    setTimeout(() => {
      field.value = 'late-value';
    }, 20);

    await expect(evaluateAsyncIn(page, buildScripts(5).waitForValue(1000))).resolves.toStrictEqual({
      found: true,
      value: 'late-value',
    });
  });

  it('gives up once the time is up', async () => {
    const { page } = createPage({ [VALUE]: [createElement({ value: '' })] });

    await expect(evaluateAsyncIn(page, buildScripts(5).waitForValue(20))).resolves.toStrictEqual({ found: false });
  });

  it('reports the value as gone when no element shows one', () => {
    expect(evaluateIn(createPage({}).page, buildScripts().isValueGone)).toBe(true);
    expect(evaluateIn(createPage({ [VALUE]: [createElement({ value: 'x' })] }).page, buildScripts().isValueGone)).toBe(
      false,
    );
  });
});

// region | Helpers

/** Builds the scripts for the test selectors. */
function buildScripts(pollIntervalMilliseconds?: number) {
  return buildPageScripts(
    pollIntervalMilliseconds === undefined
      ? { clickSelector: CLICK, valueSelector: VALUE }
      : { clickSelector: CLICK, pollIntervalMilliseconds, valueSelector: VALUE },
  );
}

/** Builds an element that records its clicks, with an optional value and text. */
function createElement({ textContent = '', value }: { textContent?: string; value?: string }): FakeElement {
  const element = new FakeHtmlElement();
  element.textContent = textContent;
  if (value !== undefined) element.value = value;

  return element;
}

/** Builds a document whose `querySelectorAll` returns the elements listed for each selector, recording each query. */
function createPage(elements: Record<string, FakeElement[]>) {
  const queried: string[] = [];
  const document = {
    querySelector: (selector: string) => {
      queried.push(selector);
      return elements[selector]?.[0] ?? null;
    },
    querySelectorAll: (selector: string) => {
      queried.push(selector);
      return elements[selector] ?? [];
    },
  };

  const page: Record<string, unknown> = { document, HTMLElement: FakeHtmlElement, setTimeout };

  return { page, queried };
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

/** An element as the scripts see it. */
type FakeElement = FakeHtmlElement;

/** A stand-in for `HTMLElement` that records its clicks. */
class FakeHtmlElement {
  clicks = 0;
  textContent = '';
  value?: string;

  /** Records a click. */
  click(): void {
    this.clicks += 1;
  }
}

// endregion | Helpers
