import http from 'node:http';

import type { FakeVercelApi } from './createFakeVercelApi.ts';

/** Serves a fake Vercel API on a free port of the loopback interface, for a spawned `thor-secret` to reach. */
export async function serveFakeVercelApi(api: FakeVercelApi): Promise<ServedFakeVercelApi> {
  const server = http.createServer((request, response) => {
    void (async () => {
      request.setEncoding('utf8');
      let body = '';
      for await (const chunk of request) body += String(chunk);
      const answered = await answer(api, request, body);
      response.writeHead(answered.status, { 'content-type': 'application/json' });
      response.end(await answered.text());
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The fake Vercel API has no port.');

  return {
    url: `http://127.0.0.1:${address.port}`,
    [Symbol.asyncDispose]: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** The served fake, with the base URL at which it answers. */
export interface ServedFakeVercelApi extends AsyncDisposable {
  readonly url: string;
}

// region | Helpers

/** Passes one HTTP request to the fake's `fetch`. */
function answer(api: FakeVercelApi, request: http.IncomingMessage, body: string): Promise<Response> {
  const headers = new Headers();
  if (typeof request.headers.authorization === 'string') headers.set('authorization', request.headers.authorization);

  return api.fetch(`https://fake.invalid${request.url ?? '/'}`, {
    headers,
    method: request.method ?? 'GET',
    ...(body !== '' && { body }),
  });
}

// endregion | Helpers
