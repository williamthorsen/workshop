import { isRecord } from '@williamthorsen/toolbelt.objects';

import { GmailApiError, type GmailEndpoint } from './GmailApiError.ts';

/** The base URL of the signed-in user's mailbox in the Gmail REST API. */
export const GMAIL_BASE_URL = 'https://gmail.googleapis.com/gmail/v1/users/me';

/** The subset of `fetch` that the client calls; the global `fetch` satisfies it. */
export type GmailFetch = (url: string, init: { readonly headers: Record<string, string> }) => Promise<Response>;

/** What the client needs: an access token for the mailbox, and the `fetch` that reaches Gmail. */
export interface GmailClientOptions {
  readonly getAccessToken: () => Promise<string>;
  readonly fetch: GmailFetch;
}

/** One page of message ids, and the token of the next page when there is one. */
export interface GmailIdPage {
  readonly messageIds: readonly string[];
  readonly nextPageToken?: string;
}

/** A message as `format=raw` returns it, with its raw RFC 822 bytes decoded. */
export interface GmailRawMessage {
  readonly id: string;
  readonly threadId: string;
  readonly labelIds: readonly string[];
  /** Milliseconds since the epoch at which Gmail received the message. */
  readonly internalDate: number;
  readonly raw: Uint8Array;
}

/** The calls that the Gmail source makes. */
export interface GmailClient {
  /** Returns the mailbox's address and its current history id. */
  getProfile(): Promise<{ readonly emailAddress: string; readonly historyId: string }>;
  listLabels(): Promise<readonly { readonly id: string; readonly name: string }[]>;
  /** Returns one page of the ids of messages added since a history id; Gmail answers 404 for an expired one. */
  listHistory(startHistoryId: string, pageToken?: string): Promise<GmailIdPage>;
  /** Returns one page of the ids of messages that a Gmail search query matches. */
  listMessages(query: string, pageToken?: string): Promise<GmailIdPage>;
  getRawMessage(id: string): Promise<GmailRawMessage>;
}

/**
 * Creates a client for the five Gmail endpoints that the source uses, throwing `GmailApiError` on a failure. A request
 * that Gmail refuses for a rate limit or a server error is retried with truncated exponential backoff, and every
 * request of the client waits out the cooldown that a refusal opens, so that concurrent requests slow to the rate that
 * Gmail accepts.
 */
export function createGmailClient(options: GmailClientOptions): GmailClient {
  /** The time in epoch milliseconds before which no request is sent. */
  let resumeAt = 0;

  /** Requests an endpoint and returns its JSON body as a record. */
  async function request(endpoint: GmailEndpoint, pathname: string, params: Record<string, string | undefined> = {}) {
    const url = new URL(`${GMAIL_BASE_URL}/${pathname}`);
    for (const [key, value] of Object.entries(params)) if (value !== undefined) url.searchParams.set(key, value);
    for (let retry = 0; ; retry += 1) {
      await waitForCooldown();
      // Fetch the token after the wait, since a long cooldown can outlast it.
      const token = await options.getAccessToken();
      const response = await options.fetch(url.href, { headers: { Authorization: `Bearer ${token}` } });
      if (response.ok) {
        const body: unknown = await response.json();
        if (!isRecord(body)) throw new GmailApiError(endpoint, undefined, 'the body is not an object');
        return body;
      }
      const { message, reason } = await readDetail(response);
      const error = new GmailApiError(endpoint, response.status, message, reason);
      if (retry >= MAX_RETRIES || !isRetryable(response.status, reason)) throw error;
      resumeAt = Math.max(resumeAt, Date.now() + computeBackoff(retry));
    }
  }

  /** Waits until the cooldown ends, including any extension that another request makes during the wait. */
  async function waitForCooldown(): Promise<void> {
    while (Date.now() < resumeAt) await sleep(resumeAt - Date.now());
  }

  return {
    async getProfile() {
      const body = await request('profile', 'profile');
      return {
        emailAddress: readString(readField(body, 'emailAddress'), 'profile', 'emailAddress'),
        historyId: readString(readField(body, 'historyId'), 'profile', 'historyId'),
      };
    },
    async listLabels() {
      const body = await request('labels', 'labels');
      return readArray(readField(body, 'labels')).map((label) => ({
        id: readString(readField(label, 'id'), 'labels', 'labels[].id'),
        name: readString(readField(label, 'name'), 'labels', 'labels[].name'),
      }));
    },
    async listHistory(startHistoryId, pageToken) {
      const body = await request('history', 'history', { startHistoryId, historyTypes: 'messageAdded', pageToken });
      const messageIds = readArray(readField(body, 'history')).flatMap((record) =>
        readArray(readField(record, 'messagesAdded')).map((added) => {
          return readString(readField(readField(added, 'message'), 'id'), 'history', 'messagesAdded[].message.id');
        }),
      );
      return withPageToken(messageIds, readField(body, 'nextPageToken'));
    },
    async listMessages(query, pageToken) {
      const body = await request('messages.list', 'messages', { q: query, pageToken });
      const messageIds = readArray(readField(body, 'messages')).map((message) =>
        readString(readField(message, 'id'), 'messages.list', 'messages[].id'),
      );
      return withPageToken(messageIds, readField(body, 'nextPageToken'));
    },
    async getRawMessage(id) {
      const body = await request('messages.get', `messages/${encodeURIComponent(id)}`, { format: 'raw' });
      const internalDate = Number(readString(readField(body, 'internalDate'), 'messages.get', 'internalDate'));
      if (!Number.isFinite(internalDate))
        throw new GmailApiError('messages.get', undefined, 'internalDate is not a number');
      return {
        id: readString(readField(body, 'id'), 'messages.get', 'id'),
        threadId: readString(readField(body, 'threadId'), 'messages.get', 'threadId'),
        labelIds: readArray(readField(body, 'labelIds')).map((label) =>
          readString(label, 'messages.get', 'labelIds[]'),
        ),
        internalDate,
        raw: Buffer.from(readString(readField(body, 'raw'), 'messages.get', 'raw'), 'base64url'),
      };
    },
  };
}

// region | Helpers

/** The delay before the first retry, which doubles with each further retry. */
const BACKOFF_BASE_MS = 1000;

/** The longest delay before a retry. */
const BACKOFF_CAP_MS = 64_000;

/** The ceiling of the random delay added to each backoff, so that refused requests do not retry in step. */
const JITTER_MAX_MS = 1000;

/** The retries of one request before its refusal is thrown. */
const MAX_RETRIES = 8;

/** The 403 reasons by which Gmail refuses a request for its per-minute rate limits. */
const RATE_LIMIT_REASONS = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);

/** Returns the delay in whole milliseconds before a retry, counted from 0. */
function computeBackoff(retry: number): number {
  return Math.min(BACKOFF_BASE_MS * 2 ** retry + Math.floor(Math.random() * JITTER_MAX_MS), BACKOFF_CAP_MS);
}

/** Reports whether a refusal can clear within minutes: a 429, a 403 for a rate limit, or a server error. */
function isRetryable(status: number, reason: string | undefined): boolean {
  if (status === 429 || status >= 500) return true;
  return status === 403 && reason !== undefined && RATE_LIMIT_REASONS.has(reason);
}

/** Returns a value that is an array, and an empty array for an absent one, which Gmail omits when it is empty. */
function readArray(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Returns the message and the reason of a Gmail error body, with the response's status text for a missing message. */
async function readDetail(response: Response): Promise<{ message: string; reason?: string }> {
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { message: response.statusText };
  }
  const error = readField(body, 'error');
  const message = readField(error, 'message');
  const errors = readField(error, 'errors');
  const reason = readField(Array.isArray(errors) ? errors[0] : undefined, 'reason');
  return {
    message: typeof message === 'string' ? message : response.statusText,
    ...(typeof reason === 'string' && { reason }),
  };
}

/** Returns a field of a value that is a record, or `undefined` for any other value. */
function readField(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

/** Returns a value that is a string, or throws a `GmailApiError` naming the field. */
function readString(value: unknown, endpoint: GmailEndpoint, field: string): string {
  if (typeof value !== 'string') throw new GmailApiError(endpoint, undefined, `${field} is not a string`);
  return value;
}

/** Resolves after a delay in milliseconds. */
function sleep(delayMs: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, delayMs));
}

/** Returns a page of ids with its next page token when the body has one. */
function withPageToken(messageIds: readonly string[], token: unknown): GmailIdPage {
  return typeof token === 'string' && token !== '' ? { messageIds, nextPageToken: token } : { messageIds };
}

// endregion | Helpers
