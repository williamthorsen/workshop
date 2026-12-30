import { describe, expect, it } from 'vitest';

import { GoogleOAuthError } from '../GoogleOAuthError.ts';
import { listenForRedirect } from '../listenForRedirect.ts';

describe(listenForRedirect, () => {
  it('listens on a loopback port and resolves to the code of a redirect that carries the state', async () => {
    const listener = await listenForRedirect({ state: 'abc', timeoutMs: 5000 });

    expect(listener.redirectUri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    const response = await fetch(`${listener.redirectUri}?state=abc&code=the-code`);

    await expect(listener.result).resolves.toBe('the-code');
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.toMatch(/received the consent/);
  });

  it('ignores a request for a path other than the redirect', async () => {
    const listener = await listenForRedirect({ state: 'abc', timeoutMs: 5000 });

    const favicon = await fetch(new URL('/favicon.ico', listener.redirectUri));
    await fetch(`${listener.redirectUri}?state=abc&code=the-code`);

    expect(favicon.status).toBe(404);
    await expect(listener.result).resolves.toBe('the-code');
  });

  it.each([
    ['carries an error', '?state=abc&error=access_denied', 'Google did not grant access: access_denied.'],
    ['carries another state', '?state=xyz&code=the-code', "The redirect's state does not match the request"],
    ['lacks a code', '?state=abc', 'The redirect does not carry a code.'],
  ])('rejects a redirect that %s', async (_name, query, message) => {
    const listener = await listenForRedirect({ state: 'abc', timeoutMs: 5000 });
    const [result, response] = await Promise.allSettled([listener.result, fetch(`${listener.redirectUri}${query}`)]);

    expect(result).toMatchObject({ status: 'rejected', reason: expect.any(GoogleOAuthError) });
    expect(result).toMatchObject({ reason: { message: expect.stringContaining(message) } });
    expect(response.status === 'fulfilled' && (await response.value.text())).toContain(message);
  });

  it('rejects and stops listening when no redirect arrives in time', async () => {
    const listener = await listenForRedirect({ state: 'abc', timeoutMs: 50 });

    await expect(listener.result).rejects.toThrow('No redirect arrived within 0.05 seconds.');
    await expect(fetch(`${listener.redirectUri}?state=abc&code=late`)).rejects.toThrow('fetch failed');
  });
});
