import http from 'node:http';

/** Serves a fake `/v1/systemone` route on a free loopback port, answering each request with `respond`'s reply. */
export async function serveFakeSystemone(respond: RespondToRequest): Promise<ServedFakeSystemone> {
  const requests: unknown[] = [];
  const server = http.createServer((request, response) => {
    void (async () => {
      request.setEncoding('utf8');
      let text = '';
      for await (const chunk of request) text += String(chunk);
      const body: unknown = JSON.parse(text);
      requests.push(body);
      const reply = await respond(body);
      response.writeHead(reply.status, { 'content-type': 'application/json' });
      response.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') throw new Error('The fake server has no port.');

  return {
    endpoint: `http://127.0.0.1:${address.port}/v1/systemone`,
    requests,
    [Symbol.asyncDispose]: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

/** Returns the reply to one request body; a string body is sent as it is, and any other value as JSON. */
export type RespondToRequest = (body: unknown) => FakeReply | Promise<FakeReply>;

/** The status and body of a fake reply. */
export interface FakeReply {
  readonly status: number;
  readonly body: unknown;
}

/** The served fake, with the endpoint at which it answers and the bodies that it received. */
export interface ServedFakeSystemone extends AsyncDisposable {
  readonly endpoint: string;
  readonly requests: readonly unknown[];
}
