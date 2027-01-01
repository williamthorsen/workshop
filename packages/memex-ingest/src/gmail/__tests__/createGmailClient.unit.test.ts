import { describe, expect, it } from 'vitest';

import { createGmailClient } from '../createGmailClient.ts';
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
});

// region | Helpers

/** Creates a client of the fake mailbox with the token that it accepts. */
function createClient(gmail: ReturnType<typeof createFakeGmail>) {
  return createGmailClient({ getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN), fetch: gmail.fetch });
}

// endregion | Helpers
