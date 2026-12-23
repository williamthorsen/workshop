import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { type RawData, WebSocketServer } from 'ws';

/**
 * Starts a fake DevTools endpoint on an ephemeral loopback port. It lists the pages that it is given, answers
 * `Runtime.evaluate` with what `evaluate` returns for the expression, answers `Page.enable` and `Page.reload`, and
 * follows a reload with `Page.loadEventFired`. It records every method and expression that reaches it.
 */
export async function startFakeDevTools(options: FakeDevToolsOptions = {}): Promise<FakeDevTools> {
  const {
    evaluate = () => ({ value: undefined }),
    pages = [{ url: 'https://example.com/tokens' }],
    reload = 'load',
  } = options;
  const expressions: string[] = [];
  const methods: string[] = [];
  const server = http.createServer();
  const sockets = new WebSocketServer({ server });

  server.on('request', (request, response) => {
    if (request.url !== '/json/list') {
      response.writeHead(404).end();
      return;
    }
    const port = String(readPort(server));
    const targets = pages.map(({ type = 'page', url }, index) => ({
      id: `page-${index}`,
      type,
      url,
      webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/page-${index}`,
    }));
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(targets));
  });

  sockets.on('connection', (socket) => {
    socket.on('message', (data) => {
      const { id, method, params } = parseCommand(data);
      methods.push(method);

      if (method === 'Runtime.evaluate') {
        const expression = typeof params['expression'] === 'string' ? params['expression'] : '';
        expressions.push(expression);
        const reply = evaluate(expression);
        if (reply === 'hang') return;
        const result =
          'exception' in reply
            ? { exceptionDetails: { text: reply.exception }, result: { type: 'object' } }
            : { result: { type: typeof reply.value, value: reply.value } };
        socket.send(JSON.stringify({ id, result }));
        return;
      }
      if (method === 'Page.reload') {
        if (reload === 'refuse') {
          socket.send(JSON.stringify({ error: { code: -32_000, message: 'refused' }, id }));
          return;
        }
        socket.send(JSON.stringify({ id, result: {} }));
        if (reload === 'load') socket.send(JSON.stringify({ method: 'Page.loadEventFired', params: {} }));
        return;
      }
      socket.send(JSON.stringify({ id, result: {} }));
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return {
    close: () =>
      new Promise((resolve) => {
        for (const client of sockets.clients) client.terminate();
        sockets.close();
        server.close(() => resolve());
      }),
    endpoint: `http://127.0.0.1:${readPort(server)}`,
    expressions,
    methods,
  };
}

/** A running fake endpoint, with what reached it. */
export interface FakeDevTools {
  readonly close: () => Promise<void>;
  readonly endpoint: string;
  /** Every expression that `Runtime.evaluate` received, in order. */
  readonly expressions: string[];
  /** Every CDP method received, in order. */
  readonly methods: string[];
}

/** How the fake answers. */
export interface FakeDevToolsOptions {
  /** Answers an expression with a value, an exception, or no reply at all. */
  readonly evaluate?: (expression: string) => FakeEvaluation;
  /** The targets that `/json/list` reports; a target is a page unless it names another type. */
  readonly pages?: readonly { readonly type?: string; readonly url: string }[];
  /** Whether a reload loads, never reports its load, or is refused. */
  readonly reload?: 'load' | 'never-load' | 'refuse';
}

/** What `Runtime.evaluate` returns: a value, an exception thrown in the page, or no reply. */
export type FakeEvaluation = 'hang' | { readonly exception: string } | { readonly value: unknown };

// region | Helpers

/** Returns whether a value is a non-array object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads a CDP command from a frame. */
function parseCommand(data: RawData): { id: unknown; method: string; params: Record<string, unknown> } {
  const buffer = Array.isArray(data) ? Buffer.concat(data) : data instanceof ArrayBuffer ? Buffer.from(data) : data;
  const text = buffer.toString('utf8');
  const command: unknown = JSON.parse(text);
  if (!isRecord(command) || typeof command['method'] !== 'string') throw new Error(`Not a CDP command: ${text}`);

  return { id: command['id'], method: command['method'], params: isRecord(command['params']) ? command['params'] : {} };
}

/** Returns the port on which a listening server accepts connections. */
function readPort(server: http.Server): number {
  const address: AddressInfo | string | null = server.address();
  if (address === null || typeof address === 'string') throw new Error('The fake endpoint is not listening.');

  return address.port;
}

// endregion | Helpers
