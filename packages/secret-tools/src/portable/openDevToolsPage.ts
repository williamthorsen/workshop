/**
 * Connects to one page of a browser through its DevTools HTTP endpoint, such as `http://127.0.0.1:9222`, and returns a
 * session that evaluates expressions in the page and reloads it. The page is the one page target whose URL starts with
 * `urlPrefix`, or the browser's only page when the prefix is omitted. Every request has a deadline. A failure rejects
 * with a `DevToolsError` whose message never contains a reply from the page.
 */
export async function openDevToolsPage({
  endpoint,
  requestTimeoutMilliseconds = DEFAULT_REQUEST_TIMEOUT_MILLISECONDS,
  urlPrefix,
}: DevToolsPageOptions): Promise<DevToolsPage> {
  const target = selectPageTarget(await listTargets(endpoint, requestTimeoutMilliseconds), urlPrefix);
  const socket = await connectSocket(target.socketUrl, requestTimeoutMilliseconds);
  const pending = new Map<number, PendingRequest>();
  const eventWaiters = new Map<string, EventWaiter[]>();
  let nextId = 0;

  socket.addEventListener('message', (event) => {
    const message = parseMessage(event.data);
    if (message === undefined) return;

    if (typeof message['id'] === 'number') {
      const request = pending.get(message['id']);
      if (request === undefined) return;

      pending.delete(message['id']);
      clearTimeout(request.timer);
      request.resolve(message);
      return;
    }
    if (typeof message['method'] !== 'string') return;

    const waiters = eventWaiters.get(message['method']) ?? [];
    eventWaiters.delete(message['method']);
    for (const waiter of waiters) waiter.notify();
  });
  socket.addEventListener('close', () => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new DevToolsError('unreachable', 'The connection to the page closed.'));
    }
    pending.clear();
    for (const waiter of eventWaiters.values().toArray().flat()) waiter.cancel();
    eventWaiters.clear();
  });

  /** Sends one command and resolves with the browser's reply, rejecting once the deadline passes. */
  function send(
    method: string,
    params: Record<string, unknown>,
    timeoutMilliseconds: number,
  ): Promise<Record<string, unknown>> {
    const id = ++nextId;

    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new DevToolsError('timeout', `The browser did not answer ${method} within ${timeoutMilliseconds} ms.`));
      }, timeoutMilliseconds);
      pending.set(id, { reject, resolve, timer });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  /** Sends a command that takes no parameters, rejecting when the browser refuses it. */
  async function sendExpectingSuccess(method: string): Promise<void> {
    const reply = await send(method, {}, requestTimeoutMilliseconds);
    if (reply['error'] !== undefined) throw new DevToolsError('protocol', `The browser refused ${method}.`);
  }

  /** Resolves once the browser sends the event, rejecting once the deadline passes. */
  function waitForEvent(method: string, timeoutMilliseconds: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new DevToolsError('timeout', `The page did not report ${method} within ${timeoutMilliseconds} ms.`));
      }, timeoutMilliseconds);
      const waiters = eventWaiters.get(method) ?? [];
      waiters.push({
        cancel: () => {
          clearTimeout(timer);
          reject(new DevToolsError('unreachable', 'The connection to the page closed.'));
        },
        notify: () => {
          clearTimeout(timer);
          resolve();
        },
      });
      eventWaiters.set(method, waiters);
    });
  }

  return {
    close: () => {
      socket.close();
    },
    evaluate: async (expression, timeoutMilliseconds = requestTimeoutMilliseconds) => {
      const reply = await send(
        'Runtime.evaluate',
        { awaitPromise: true, expression, returnByValue: true },
        timeoutMilliseconds,
      );
      const result = reply['result'];
      if (reply['error'] !== undefined || !isRecord(result) || result['exceptionDetails'] !== undefined) {
        throw new DevToolsError('protocol', 'The page did not evaluate the expression.');
      }

      return isRecord(result['result']) ? result['result']['value'] : undefined;
    },
    reload: async (loadTimeoutMilliseconds = requestTimeoutMilliseconds) => {
      await sendExpectingSuccess('Page.enable');
      await Promise.all([
        waitForEvent('Page.loadEventFired', loadTimeoutMilliseconds),
        sendExpectingSuccess('Page.reload'),
      ]);
    },
    url: target.url,
  };
}

/** The deadline of each request when the caller does not set one. */
export const DEFAULT_REQUEST_TIMEOUT_MILLISECONDS = 5000;

/** A failure to reach or drive a page, named by its kind. */
export class DevToolsError extends Error {
  readonly kind: DevToolsErrorKind;

  constructor(kind: DevToolsErrorKind, message: string) {
    super(message);
    this.name = 'DevToolsError';
    this.kind = kind;
  }
}

/** What a page session can do. */
export interface DevToolsPage {
  /** Closes the connection; the page stays as it is. */
  readonly close: () => void;
  /** Evaluates an expression in the page, awaiting a promise that it returns, and resolves to its value. */
  readonly evaluate: (expression: string, timeoutMilliseconds?: number) => Promise<unknown>;
  /** Reloads the page and resolves once it reports its load event. */
  readonly reload: (loadTimeoutMilliseconds?: number) => Promise<void>;
  /** The page's URL when the session opened. */
  readonly url: string;
}

/** Why a page could not be reached or driven. */
export type DevToolsErrorKind = 'ambiguous-page' | 'no-page' | 'protocol' | 'timeout' | 'unreachable';

/** The page to open, and the deadline of each request. */
export interface DevToolsPageOptions {
  /** The browser's DevTools HTTP endpoint, such as `http://127.0.0.1:9222`. */
  readonly endpoint: string;
  readonly requestTimeoutMilliseconds?: number;
  readonly urlPrefix?: string;
}

// region | Helpers

/** Opens a WebSocket and resolves once it is open. */
function connectSocket(socketUrl: string, timeoutMilliseconds: number): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(socketUrl);
    const timer = setTimeout(() => {
      socket.close();
      reject(new DevToolsError('timeout', `The page did not accept a connection within ${timeoutMilliseconds} ms.`));
    }, timeoutMilliseconds);
    socket.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(socket);
    });
    socket.addEventListener('error', () => {
      clearTimeout(timer);
      reject(new DevToolsError('unreachable', `Could not connect to the page at ${socketUrl}.`));
    });
  });
}

/** Returns whether a value is a non-array object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Reads the page targets that the endpoint's `/json/list` reports. */
async function listTargets(endpoint: string, timeoutMilliseconds: number): Promise<PageTarget[]> {
  const listUrl = `${endpoint.replace(/\/+$/, '')}/json/list`;
  let document: unknown;
  try {
    const response = await fetch(listUrl, { signal: AbortSignal.timeout(timeoutMilliseconds) });
    document = await response.json();
  } catch {
    throw new DevToolsError('unreachable', `The DevTools endpoint ${endpoint} did not answer.`);
  }
  if (!Array.isArray(document)) {
    throw new DevToolsError('protocol', `The DevTools endpoint ${endpoint} did not list its targets.`);
  }

  const targets: PageTarget[] = [];
  for (const target of document) {
    if (!isRecord(target) || target['type'] !== 'page') continue;

    const { url, webSocketDebuggerUrl: socketUrl } = target;
    if (typeof url === 'string' && typeof socketUrl === 'string') targets.push({ socketUrl, url });
  }

  return targets;
}

/** Parses a frame as a JSON object, returning `undefined` for anything else. */
function parseMessage(data: unknown): Record<string, unknown> | undefined {
  try {
    const message: unknown = JSON.parse(String(data));
    return isRecord(message) ? message : undefined;
  } catch {
    return undefined;
  }
}

/** Selects the one page that the prefix names, or the only page without a prefix. */
function selectPageTarget(targets: PageTarget[], urlPrefix: string | undefined): PageTarget {
  const matches = urlPrefix === undefined ? targets : targets.filter(({ url }) => url.startsWith(urlPrefix));
  const described = urlPrefix === undefined ? 'open pages' : `pages whose URL starts with ${urlPrefix}`;
  const [only] = matches;
  if (only === undefined) throw new DevToolsError('no-page', `The browser does not have any ${described}.`);
  if (matches.length > 1) {
    throw new DevToolsError('ambiguous-page', `The browser has ${matches.length} ${described}, and one is expected.`);
  }

  return only;
}

/** A caller awaiting an event, which the session notifies or cancels. */
interface EventWaiter {
  readonly cancel: () => void;
  readonly notify: () => void;
}

/** A request awaiting its reply. */
interface PendingRequest {
  readonly reject: (error: Error) => void;
  readonly resolve: (message: Record<string, unknown>) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

/** A page that the endpoint lists, with the socket that drives it. */
interface PageTarget {
  readonly socketUrl: string;
  readonly url: string;
}

// endregion | Helpers
