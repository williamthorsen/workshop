import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createGmailClient, type GmailFetch } from '../createGmailClient.ts';
import { GmailApiError } from '../GmailApiError.ts';
import { createFakeGmail, FAKE_ACCESS_TOKEN, FAKE_EMAIL_ADDRESS } from '../test-utils/createFakeGmail.ts';

describe(createGmailClient, () => {
  it("returns the profile's address and history id, and the labels", async () => {
    const gmail = createFakeGmail();
    const client = createClient(gmail);
    gmail.addMessage({ id: 'm1', time: '2026-12-02T10:00:00Z' });

    await expect(client.getProfile()).resolves.toStrictEqual({
      emailAddress: FAKE_EMAIL_ADDRESS,
      historyId: gmail.historyId(),
    });
    await expect(client.listLabels()).resolves.toContainEqual({ id: 'Label_1', name: 'Receipts' });
  });

  it('returns one page of history at a time, with the token of the next page', async () => {
    const gmail = createFakeGmail({ pageSize: 2 });
    const client = createClient(gmail);
    const start = gmail.historyId();
    for (const id of ['m1', 'm2', 'm3']) gmail.addMessage({ id, time: '2026-12-02T10:00:00Z' });

    const first = await client.listHistory(start);
    expect(first).toStrictEqual({ messageIds: ['m1', 'm2'], nextPageToken: '2' });
    await expect(client.listHistory(start, first.nextPageToken)).resolves.toStrictEqual({ messageIds: ['m3'] });
    expect(gmail.calls.history).toBe(2);
  });

  it('lists the messages that a query matches, one page at a time', async () => {
    const gmail = createFakeGmail({ pageSize: 1 });
    const client = createClient(gmail);
    gmail.addMessage({ id: 'old', time: '2026-11-30T10:00:00Z' });
    gmail.addMessage({ id: 'new', time: '2026-12-02T10:00:00Z' });

    const query = `after:${Date.parse('2026-12-01T00:00:00Z') / 1000}`;
    await expect(client.listMessages(query)).resolves.toStrictEqual({ messageIds: ['new'] });
  });

  it('returns a raw message with its bytes decoded and its receipt time in milliseconds', async () => {
    const gmail = createFakeGmail();
    gmail.addMessage({
      id: 'm1',
      threadId: 't1',
      labelIds: ['INBOX', 'Label_1'],
      time: '2026-12-02T10:00:00Z',
      raw: 'Subject: Hi\r\n\r\nHello.',
    });

    const message = await createClient(gmail).getRawMessage('m1');

    expect(message).toMatchObject({
      id: 'm1',
      threadId: 't1',
      labelIds: ['INBOX', 'Label_1'],
      internalDate: Date.parse('2026-12-02T10:00:00Z'),
    });
    expect(Buffer.from(message.raw).toString('utf8')).toBe('Subject: Hi\r\n\r\nHello.');
  });

  it("throws a GmailApiError with the endpoint, the status, and Gmail's message", async () => {
    const gmail = createFakeGmail();
    gmail.expireHistoryBefore('500');

    const request = createClient(gmail).listHistory('101');

    await expect(request).rejects.toBeInstanceOf(GmailApiError);
    await expect(request).rejects.toMatchObject({
      endpoint: 'history',
      status: 404,
      message: expect.stringContaining('not found'),
    });
  });

  it("includes Gmail's reason in the error and its message", async () => {
    const body = { error: { code: 403, message: 'Forbidden', errors: [{ reason: 'domainPolicy' }] } };
    const client = createGmailClient({
      getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN),
      fetch: () => Promise.resolve(Response.json(body, { status: 403 })),
    });

    await expect(client.getProfile()).rejects.toMatchObject({
      status: 403,
      reason: 'domainPolicy',
      message: 'Gmail profile answered 403 (domainPolicy): Forbidden',
    });
  });

  it('leaves the reason undefined for an error body that is not JSON', async () => {
    const client = createGmailClient({
      getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN),
      fetch: () => Promise.resolve(new Response('<html>', { status: 403, statusText: 'Forbidden' })),
    });

    await expect(client.getProfile()).rejects.toMatchObject({
      reason: undefined,
      message: 'Gmail profile answered 403: Forbidden',
    });
  });

  it('sends the access token as a bearer token', async () => {
    const gmail = createFakeGmail();
    const client = createGmailClient({ getAccessToken: () => Promise.resolve('wrong'), fetch: gmail.fetch });

    await expect(client.getProfile()).rejects.toMatchObject({ status: 401 });
  });

  describe('retries', () => {
    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it.each([
      { status: 429 },
      { status: 403, reason: 'rateLimitExceeded' },
      { status: 403, reason: 'userRateLimitExceeded' },
      { status: 500, reason: 'backendError' },
      { status: 503 },
    ])('retries a $status $reason after at least a second', async ({ status, reason }) => {
      const fetch = createScriptedFetch([refusal(status, reason), profileResponse()]);
      const client = createGmailClient({ getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN), fetch });

      const request = client.getProfile();
      await vi.advanceTimersByTimeAsync(999);
      expect(fetch.calls()).toBe(1);
      await vi.advanceTimersByTimeAsync(1001);

      await expect(request).resolves.toMatchObject({ emailAddress: FAKE_EMAIL_ADDRESS });
      expect(fetch.calls()).toBe(2);
    });

    it('throws the last refusal after 8 retries', async () => {
      const fetch = createScriptedFetch(Array.from({ length: 9 }, () => refusal(403, 'userRateLimitExceeded')));
      const client = createGmailClient({ getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN), fetch });

      const caught = captureRejection(client.getProfile());
      await vi.runAllTimersAsync();

      await expect(caught).resolves.toMatchObject({ status: 403, reason: 'userRateLimitExceeded' });
      expect(fetch.calls()).toBe(9);
    });

    it('holds back every request of the client during a cooldown', async () => {
      const fetch = createScriptedFetch([refusal(429), profileResponse(), profileResponse()]);
      const client = createGmailClient({ getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN), fetch });

      const first = client.getProfile();
      await vi.advanceTimersByTimeAsync(0);
      const second = client.getProfile();
      await vi.advanceTimersByTimeAsync(999);
      expect(fetch.calls()).toBe(1);
      await vi.advanceTimersByTimeAsync(1001);

      await expect(Promise.all([first, second])).resolves.toHaveLength(2);
      expect(fetch.calls()).toBe(3);
    });

    it.each([
      { status: 401 },
      { status: 404 },
      { status: 403, reason: 'dailyLimitExceeded' },
      { status: 403, reason: 'domainPolicy' },
      { status: 403 },
    ])('does not retry a $status $reason', async ({ status, reason }) => {
      const fetch = createScriptedFetch([refusal(status, reason)]);
      const client = createGmailClient({ getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN), fetch });

      await expect(client.getProfile()).rejects.toMatchObject({ status });
      expect(fetch.calls()).toBe(1);
    });
  });
});

// region | Helpers

/** Resolves to the error with which a promise rejects, so that a test can run timers before asserting on it. */
async function captureRejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('the promise resolved');
}

/** Creates a client of the fake mailbox with the token that it accepts. */
function createClient(gmail: ReturnType<typeof createFakeGmail>) {
  return createGmailClient({ getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN), fetch: gmail.fetch });
}

/** Creates a `fetch` that answers each request with the next response that a factory in the script builds. */
function createScriptedFetch(script: readonly (() => Response)[]): GmailFetch & { calls(): number } {
  let calls = 0;
  /** Answers one request from the script. */
  function fetch(): Promise<Response> {
    const next = script[calls];
    calls += 1;
    if (next === undefined) throw new Error('the script does not have another response');
    return Promise.resolve(next());
  }
  return Object.assign(fetch, { calls: () => calls });
}

/** Returns a factory of a successful profile response. */
function profileResponse(): () => Response {
  return () => Response.json({ emailAddress: FAKE_EMAIL_ADDRESS, historyId: '100' });
}

/** Returns a factory of a Gmail error response with a status and, optionally, a reason. */
function refusal(status: number, reason?: string): () => Response {
  const errors = reason === undefined ? [] : [{ reason }];
  return () => Response.json({ error: { code: status, message: 'refused', errors } }, { status });
}

// endregion | Helpers
