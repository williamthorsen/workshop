import { afterEach, describe, expect, it } from 'vitest';

import { DevToolsError, openDevToolsPage } from '../openDevToolsPage.ts';
import { type FakeDevTools, type FakeDevToolsOptions, startFakeDevTools } from '../test-utils/startFakeDevTools.ts';

const started: FakeDevTools[] = [];

describe(openDevToolsPage, () => {
  afterEach(async () => {
    await Promise.all(started.splice(0).map((fake) => fake.close()));
  });

  describe('target selection', () => {
    it('opens the only page when no prefix is given, ignoring targets that are not pages', async () => {
      const { endpoint } = await start({
        pages: [{ url: 'https://id.example.com/tokens' }, { type: 'service_worker', url: 'https://id.example.com/sw' }],
      });

      const page = await openDevToolsPage({ endpoint });
      page.close();

      expect(page.url).toBe('https://id.example.com/tokens');
    });

    it('opens the one page whose URL starts with the prefix', async () => {
      const { endpoint } = await start({
        pages: [{ url: 'https://mail.example.com/' }, { url: 'https://id.example.com/tokens' }],
      });

      const page = await openDevToolsPage({ endpoint, urlPrefix: 'https://id.example.com/' });
      page.close();

      expect(page.url).toBe('https://id.example.com/tokens');
    });

    it('refuses when no page matches', async () => {
      const { endpoint } = await start({ pages: [{ url: 'https://mail.example.com/' }] });

      await expect(openDevToolsPage({ endpoint, urlPrefix: 'https://id.example.com/' })).rejects.toMatchObject({
        kind: 'no-page',
      });
    });

    it('refuses when several pages match, naming the count', async () => {
      const { endpoint } = await start({
        pages: [{ url: 'https://a.example.com/' }, { url: 'https://b.example.com/' }],
      });

      const failure = openDevToolsPage({ endpoint });

      await expect(failure).rejects.toMatchObject({ kind: 'ambiguous-page' });
      await expect(failure).rejects.toThrow('The browser has 2 open pages, and one is expected.');
    });
  });

  it('reports an endpoint that does not answer as unreachable', async () => {
    const { endpoint } = await start();
    await started.pop()?.close();

    await expect(openDevToolsPage({ endpoint })).rejects.toMatchObject({ kind: 'unreachable' });
  });

  describe('evaluate', () => {
    it('resolves to the value of the expression', async () => {
      const { endpoint, expressions } = await start({ evaluate: () => ({ value: 3 }) });
      const page = await openDevToolsPage({ endpoint });

      const value = await page.evaluate('1 + 2');
      page.close();

      expect(value).toBe(3);
      expect(expressions).toStrictEqual(['1 + 2']);
    });

    it('rejects an expression that throws in the page without the exception text', async () => {
      const { endpoint } = await start({ evaluate: () => ({ exception: 'Uncaught: token-in-message' }) });
      const page = await openDevToolsPage({ endpoint });

      const failure = page.evaluate('boom()');

      await expect(failure).rejects.toBeInstanceOf(DevToolsError);
      await expect(failure).rejects.not.toThrow(/token-in-message/);
      page.close();
    });

    it('rejects once the deadline passes', async () => {
      const { endpoint } = await start({ evaluate: () => 'hang' });
      const page = await openDevToolsPage({ endpoint });

      await expect(page.evaluate('new Promise(() => {})', 50)).rejects.toMatchObject({ kind: 'timeout' });
      page.close();
    });
  });

  describe('reload', () => {
    it('enables page events, reloads, and resolves on the load event', async () => {
      const { endpoint, methods } = await start();
      const page = await openDevToolsPage({ endpoint });

      await page.reload();
      page.close();

      expect(methods).toStrictEqual(['Page.enable', 'Page.reload']);
    });

    it('rejects a reload that the browser refuses', async () => {
      const { endpoint } = await start({ reload: 'refuse' });
      const page = await openDevToolsPage({ endpoint });

      await expect(page.reload()).rejects.toMatchObject({ kind: 'protocol' });
      page.close();
    });

    it('rejects a reload whose load event does not arrive by the deadline', async () => {
      const { endpoint } = await start({ reload: 'never-load' });
      const page = await openDevToolsPage({ endpoint });

      await expect(page.reload(50)).rejects.toMatchObject({ kind: 'timeout' });
      page.close();
    });
  });
});

// region | Helpers

/** Starts the fake endpoint for one test, which `afterEach` closes. */
async function start(options?: FakeDevToolsOptions): Promise<FakeDevTools> {
  const fake = await startFakeDevTools(options);
  started.push(fake);

  return fake;
}

// endregion | Helpers
