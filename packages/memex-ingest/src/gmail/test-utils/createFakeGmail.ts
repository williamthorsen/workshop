import type { GmailFetch } from '../createGmailClient.ts';
import type { GmailEndpoint } from '../GmailApiError.ts';

/** A message in the fake mailbox. `raw` is the RFC 822 text, which the fake serves as base64url. */
export interface FakeMessage {
  readonly id: string;
  readonly threadId?: string;
  readonly labelIds?: readonly string[];
  /** An RFC 3339 date-time at which Gmail received the message. */
  readonly time: string;
  readonly raw?: string;
}

/** An in-memory Gmail mailbox that serves the five endpoints that the client calls. */
export interface FakeGmail {
  readonly fetch: GmailFetch;
  /** The number of requests made to each endpoint. */
  readonly calls: Record<GmailEndpoint, number>;
  /** Adds a message and records its addition in the history; returns the history id of the addition. */
  addMessage(message: FakeMessage): string;
  /** Removes a message, so that a later `messages.get` for it answers 404. */
  deleteMessage(id: string): void;
  /** Makes `history.list` answer 404 for a start history id below this one, as Gmail does for an expired id. */
  expireHistoryBefore(historyId: string): void;
  /**
   * Makes an endpoint answer with a status, and with `reason` as the body's `error.errors[0].reason`, once it has
   * served `afterCalls` more requests.
   */
  fail(
    endpoint: GmailEndpoint,
    status: number,
    options?: { readonly afterCalls?: number; readonly reason?: string },
  ): void;
  /** Returns the mailbox's current history id. */
  historyId(): string;
  /**
   * Limits the requests that the fake serves in any 60 seconds of `Date.now()` time, refusing the excess with a status
   * and a reason. A refused request counts toward the limit, as Gmail counts it toward its quota.
   */
  setQuota(quota: FakeQuota): void;
}

/** A per-minute request limit of the fake, and the refusal with which it answers the excess. */
export interface FakeQuota {
  readonly requestsPerMinute: number;
  readonly status: number;
  readonly reason?: string;
}

/** The access token that the fake accepts unless `createFakeGmail` is given another. */
export const FAKE_ACCESS_TOKEN = 'fake-token';

/** The labels that the fake mailbox lists: the system labels, and one user label. */
export const FAKE_LABELS = [
  { id: 'INBOX', name: 'INBOX' },
  { id: 'SENT', name: 'SENT' },
  { id: 'DRAFT', name: 'DRAFT' },
  { id: 'SPAM', name: 'SPAM' },
  { id: 'TRASH', name: 'TRASH' },
  { id: 'CATEGORY_PROMOTIONS', name: 'CATEGORY_PROMOTIONS' },
  { id: 'Label_1', name: 'Receipts' },
];

/** The address of the fake mailbox unless `createFakeGmail` is given another. */
export const FAKE_EMAIL_ADDRESS = 'me@example.com';

/**
 * Creates a fake Gmail mailbox. A request without the expected bearer token answers 401, and each list endpoint
 * serves `pageSize` ids per page, so that a test exercises paging with a few messages.
 */
export function createFakeGmail({
  token = FAKE_ACCESS_TOKEN,
  pageSize = 100,
  emailAddress = FAKE_EMAIL_ADDRESS,
} = {}): FakeGmail {
  const messages = new Map<string, FakeMessage>();
  const history: { readonly id: number; readonly messageId: string }[] = [];
  const failures = new Map<GmailEndpoint, { status: number; afterCalls: number; reason?: string }>();
  /** The times of the requests within the last minute, when a quota is set. */
  const requestTimes: number[] = [];
  let quota: FakeQuota | undefined;
  const calls: Record<GmailEndpoint, number> = {
    history: 0,
    labels: 0,
    'messages.get': 0,
    'messages.list': 0,
    profile: 0,
  };
  let current = 100;
  let oldestValid = 0;

  /** Serves one request after counting it and applying the quota and any configured failure. */
  function serve(endpoint: GmailEndpoint, url: URL): Response {
    calls[endpoint] += 1;
    if (quota !== undefined && isOverQuota(quota)) return refuse(quota.status, 'quota exceeded', quota.reason);
    const failure = failures.get(endpoint);
    if (failure !== undefined) {
      if (failure.afterCalls <= 0) return refuse(failure.status, 'injected failure', failure.reason);
      failure.afterCalls -= 1;
    }
    if (endpoint === 'profile') return respond(200, { emailAddress, historyId: String(current) });
    if (endpoint === 'labels') return respond(200, { labels: FAKE_LABELS });
    if (endpoint === 'history') return serveHistory(url);
    if (endpoint === 'messages.list') return serveList(url);
    return serveMessage(url);
  }

  /** Serves a page of the history records added after the start history id. */
  function serveHistory(url: URL): Response {
    const start = Number(url.searchParams.get('startHistoryId'));
    if (start < oldestValid) return respond(404, { error: { message: 'Requested entity was not found.' } });
    const records = history
      .filter((record) => record.id > start)
      .map((record) => ({ id: String(record.id), messagesAdded: [{ message: { id: record.messageId } }] }));
    const { page, nextPageToken } = paginate(records, url);
    return respond(200, { history: page, historyId: String(current), ...(nextPageToken && { nextPageToken }) });
  }

  /** Serves a page of the messages, newest first, that an `after:<seconds>` query matches, without spam or trash. */
  function serveList(url: URL): Response {
    const after = Number(/after:(\d+)/.exec(url.searchParams.get('q') ?? '')?.[1] ?? 0);
    const matching = messages
      .values()
      .filter((message) => Date.parse(message.time) >= after * 1000)
      .filter((message) => (message.labelIds ?? []).every((label) => !(label === 'SPAM' || label === 'TRASH')))
      .toArray()
      .toSorted((a, b) => Date.parse(b.time) - Date.parse(a.time))
      .map((message) => ({ id: message.id, threadId: message.threadId ?? message.id }));
    const { page, nextPageToken } = paginate(matching, url);
    return respond(200, { messages: page, ...(nextPageToken && { nextPageToken }) });
  }

  /** Serves one message in `format=raw`. */
  function serveMessage(url: URL): Response {
    const id = decodeURIComponent(url.pathname.split('/').at(-1) ?? '');
    const message = messages.get(id);
    if (message === undefined) return respond(404, { error: { message: 'Requested entity was not found.' } });
    const raw = message.raw ?? `From: ann@example.com\r\nSubject: ${message.id}\r\n\r\nBody of ${message.id}.`;
    return respond(200, {
      id: message.id,
      threadId: message.threadId ?? message.id,
      labelIds: message.labelIds ?? ['INBOX'],
      internalDate: String(Date.parse(message.time)),
      raw: Buffer.from(raw, 'utf8').toString('base64url'),
    });
  }

  /** Records a request's time and reports whether the requests in the last minute, this one included, exceed it. */
  function isOverQuota({ requestsPerMinute }: FakeQuota): boolean {
    const now = Date.now();
    while (requestTimes[0] !== undefined && requestTimes[0] <= now - 60_000) requestTimes.shift();
    requestTimes.push(now);
    return requestTimes.length > requestsPerMinute;
  }

  /** Returns the page of items that the request's page token selects, and the token of the next page. */
  function paginate<T>(items: readonly T[], url: URL): { page: readonly T[]; nextPageToken?: string } {
    const offset = Number(url.searchParams.get('pageToken') ?? 0);
    const end = offset + pageSize;
    return { page: items.slice(offset, end), ...(end < items.length && { nextPageToken: String(end) }) };
  }

  return {
    calls,
    fetch: (input, init) => {
      if (init.headers['Authorization'] !== `Bearer ${token}`) {
        return Promise.resolve(respond(401, { error: { message: 'Invalid Credentials' } }));
      }
      const url = new URL(input);
      return Promise.resolve(serve(routeEndpoint(url), url));
    },
    addMessage(message) {
      messages.set(message.id, message);
      current += 1;
      history.push({ id: current, messageId: message.id });
      return String(current);
    },
    deleteMessage(id) {
      messages.delete(id);
    },
    expireHistoryBefore(historyId) {
      oldestValid = Number(historyId);
    },
    fail(endpoint, status, { afterCalls = 0, reason } = {}) {
      failures.set(endpoint, { status, afterCalls, ...(reason !== undefined && { reason }) });
    },
    historyId: () => String(current),
    setQuota(limit) {
      quota = limit;
    },
  };
}

// region | Helpers

/** Returns a Gmail error response with a status, a message, and optionally a reason. */
function refuse(status: number, message: string, reason: string | undefined): Response {
  return respond(status, { error: { code: status, message, errors: reason === undefined ? [] : [{ reason }] } });
}

/** Returns a JSON response with a status. */
function respond(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { 'Content-Type': 'application/json' } });
}

/** Returns the endpoint that a request's path names. */
function routeEndpoint(url: URL): GmailEndpoint {
  const path = url.pathname.replace(/^\/gmail\/v1\/users\/me\//, '');
  if (path === 'profile') return 'profile';
  if (path === 'labels') return 'labels';
  if (path === 'history') return 'history';
  if (path === 'messages') return 'messages.list';
  if (path.startsWith('messages/')) return 'messages.get';
  throw new Error(`the fake Gmail does not serve ${url.pathname}`);
}

// endregion | Helpers
