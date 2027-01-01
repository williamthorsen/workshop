import { describe, expect, it, vi } from 'vitest';

import type { SourceState, Watermark } from '../../model/types.ts';
import {
  createFakeGoogleToken,
  FAKE_CLIENT,
  FAKE_REFRESH_TOKEN,
} from '../../oauth/test-utils/createFakeGoogleToken.ts';
import { createMemorySecretStore } from '../../test-utils/createMemorySecretStore.ts';
import { createGmailSource } from '../createGmailSource.ts';
import { createGmailTokenProvider } from '../createGmailTokenProvider.ts';
import { writeGmailCredential } from '../gmailCredential.ts';
import { createFakeGmail, FAKE_ACCESS_TOKEN, type FakeGmail } from '../test-utils/createFakeGmail.ts';

const START: Watermark = { time: '2026-12-01T00:00:00Z', items: [] };

describe(createGmailSource, () => {
  it('lists the messages since the start watermark without a cursor, and records the history id as its cursor', async () => {
    const gmail = createFakeGmail({ pageSize: 2 });
    gmail.addMessage({
      id: 'm1',
      threadId: 't1',
      labelIds: ['INBOX', 'Label_1'],
      time: '2026-12-02T10:00:00Z',
      raw: 'From: Ann Lee <ann@example.com>\r\nSubject: Hi\r\n\r\nHello.',
    });
    gmail.addMessage({ id: 'm2', time: '2026-12-02T11:00:00Z' });
    gmail.addMessage({ id: 'm3', time: '2026-12-02T12:00:00Z' });

    const read = await createSource(gmail).read(undefined, START);

    expect(read).toMatchObject({ status: 'complete', cursor: gmail.historyId() });
    expect(read.items.map((item) => item.id).toSorted()).toStrictEqual(['m1', 'm2', 'm3']);
    expect(read.items.find((item) => item.id === 'm1')).toStrictEqual({
      source: 'mail',
      id: 'm1',
      group: 't1',
      time: '2026-12-02T10:00:00.000Z',
      sender: 'Ann Lee <ann@example.com>',
      labels: ['INBOX', 'Receipts'],
      text: 'Hello.',
    });
  });

  it('starts a listing a day before the start watermark, leaving the overlap to the watermark', async () => {
    const gmail = createFakeGmail();
    gmail.addMessage({ id: 'before', time: '2026-11-30T12:00:00Z' });
    gmail.addMessage({ id: 'long-before', time: '2026-11-29T12:00:00Z' });

    const read = await createSource(gmail).read(undefined, START);

    expect(read.items.map((item) => item.id)).toStrictEqual(['before']);
  });

  it('reads only the messages added since the cursor', async () => {
    const gmail = createFakeGmail();
    gmail.addMessage({ id: 'old', time: '2026-12-02T09:00:00Z' });
    const cursor = gmail.historyId();
    gmail.addMessage({ id: 'new', time: '2026-12-02T10:00:00Z' });

    const read = await createSource(gmail).read(buildEntry(cursor), START);

    expect(read).toMatchObject({ status: 'complete', cursor: gmail.historyId(), exact: true });
    expect(read.items.map((item) => item.id)).toStrictEqual(['new']);
    expect(gmail.calls['messages.list']).toBe(0);
  });

  it('falls back to listing from the start watermark when Gmail reports the cursor expired', async () => {
    const gmail = createFakeGmail();
    gmail.addMessage({ id: 'm1', time: '2026-12-02T09:00:00Z' });
    const cursor = gmail.historyId();
    gmail.addMessage({ id: 'm2', time: '2026-12-02T10:00:00Z' });
    gmail.expireHistoryBefore(gmail.historyId());

    const read = await createSource(gmail).read(buildEntry(cursor), START);

    expect(read).toMatchObject({ status: 'complete', cursor: gmail.historyId() });
    expect(read).not.toHaveProperty('exact');
    expect(read.items.map((item) => item.id).toSorted()).toStrictEqual(['m1', 'm2']);
  });

  it('yields sent messages, and never a draft, spam, or trash', async () => {
    const gmail = createFakeGmail();
    const cursor = gmail.historyId();
    gmail.addMessage({ id: 'sent', labelIds: ['SENT'], time: '2026-12-02T10:00:00Z' });
    gmail.addMessage({ id: 'draft', labelIds: ['DRAFT'], time: '2026-12-02T10:00:00Z' });
    gmail.addMessage({ id: 'spam', labelIds: ['SPAM'], time: '2026-12-02T10:00:00Z' });
    gmail.addMessage({ id: 'trash', labelIds: ['TRASH'], time: '2026-12-02T10:00:00Z' });

    const read = await createSource(gmail).read(buildEntry(cursor), START);

    expect(read.items.map((item) => item.id)).toStrictEqual(['sent']);
  });

  it('skips a message deleted between its listing and its fetch', async () => {
    const gmail = createFakeGmail();
    const cursor = gmail.historyId();
    gmail.addMessage({ id: 'gone', time: '2026-12-02T10:00:00Z' });
    gmail.addMessage({ id: 'kept', time: '2026-12-02T10:00:00Z' });
    gmail.deleteMessage('gone');

    const read = await createSource(gmail).read(buildEntry(cursor), START);

    expect(read).toMatchObject({ status: 'complete' });
    expect(read.items.map((item) => item.id)).toStrictEqual(['kept']);
  });

  it('is incomplete with the messages fetched so far when a fetch fails after the first', async () => {
    const gmail = createFakeGmail();
    const cursor = gmail.historyId();
    for (const id of ['m1', 'm2', 'm3']) gmail.addMessage({ id, time: '2026-12-02T10:00:00Z' });
    gmail.fail('messages.get', 503, { afterCalls: 1 });

    const read = await readWithFakeTimers(() => createSource(gmail).read(buildEntry(cursor), START));

    expect(read).toMatchObject({ status: 'incomplete', error: expect.stringContaining('503') });
    expect(read).not.toHaveProperty('cursor');
    expect(read.items.map((item) => item.id)).toStrictEqual(['m1']);
  });

  it('is incomplete when a listing page fails', async () => {
    const gmail = createFakeGmail({ pageSize: 1 });
    for (const id of ['m1', 'm2']) gmail.addMessage({ id, time: '2026-12-02T10:00:00Z' });
    gmail.fail('messages.list', 429, { afterCalls: 1 });

    const read = await readWithFakeTimers(() => createSource(gmail).read(undefined, START));

    expect(read).toMatchObject({ status: 'incomplete', items: [], error: expect.stringContaining('429') });
  });

  it('completes a read of more messages than the per-minute quota allows', async () => {
    const gmail = createFakeGmail();
    const cursor = gmail.historyId();
    const ids = Array.from({ length: 40 }, (_, index) => `m${String(index).padStart(2, '0')}`);
    for (const id of ids) gmail.addMessage({ id, time: '2026-12-02T10:00:00Z' });
    gmail.setQuota({ requestsPerMinute: 30, status: 403, reason: 'userRateLimitExceeded' });

    const read = await readWithFakeTimers(() => createSource(gmail).read(buildEntry(cursor), START));

    expect(read).toMatchObject({ status: 'complete' });
    expect(read.items.map((item) => item.id).toSorted()).toStrictEqual(ids);
  });

  it('is incomplete with the messages fetched so far, naming the reason, when a quota refusal outlasts the retries', async () => {
    const gmail = createFakeGmail();
    const cursor = gmail.historyId();
    for (const id of ['m1', 'm2', 'm3']) gmail.addMessage({ id, time: '2026-12-02T10:00:00Z' });
    gmail.fail('messages.get', 403, { afterCalls: 1, reason: 'userRateLimitExceeded' });

    const read = await readWithFakeTimers(() => createSource(gmail).read(buildEntry(cursor), START));

    expect(read).toMatchObject({ status: 'incomplete', error: expect.stringContaining('userRateLimitExceeded') });
    expect(read.items.map((item) => item.id)).toStrictEqual(['m1']);
  });

  it.each([
    { status: 403, reason: 'dailyLimitExceeded' },
    { status: 429, reason: undefined },
  ])('is incomplete, not unreadable, when Gmail refuses the profile with a $status $reason', async (refusal) => {
    const gmail = createFakeGmail();
    gmail.fail('profile', refusal.status, { ...(refusal.reason !== undefined && { reason: refusal.reason }) });

    const read = await readWithFakeTimers(() => createSource(gmail).read(undefined, START));

    expect(read).toMatchObject({
      status: 'incomplete',
      items: [],
      error: expect.stringContaining(String(refusal.status)),
    });
  });

  it('is unreadable when Gmail refuses a message with a 403 for a reason other than a quota', async () => {
    const gmail = createFakeGmail();
    for (const id of ['m1', 'm2']) gmail.addMessage({ id, time: '2026-12-02T10:00:00Z' });
    gmail.fail('messages.get', 403, { reason: 'domainPolicy' });

    const read = await createSource(gmail).read(undefined, START);

    expect(read).toMatchObject({ status: 'unreadable', items: [], error: expect.stringContaining('domainPolicy') });
  });

  it('is unreadable, without items, when Gmail refuses the token at any step', async () => {
    const refused = createFakeGmail();
    const wrongToken = createGmailSource({
      id: 'mail',
      getAccessToken: () => Promise.resolve('x'),
      fetch: refused.fetch,
    });
    await expect(wrongToken.read(undefined, START)).resolves.toMatchObject({ status: 'unreadable', items: [] });

    const gmail = createFakeGmail();
    for (const id of ['m1', 'm2']) gmail.addMessage({ id, time: '2026-12-02T10:00:00Z' });
    gmail.fail('messages.get', 401, { afterCalls: 1 });
    const read = await createSource(gmail).read(undefined, START);

    expect(read).toMatchObject({ status: 'unreadable', items: [], error: expect.stringContaining('401') });
  });

  it.each([
    ['unreadable when Google refuses a refresh partway through a read', 400, 'unreadable', 'auth gmail'],
    ['incomplete when the token endpoint fails partway through a read', 503, 'incomplete', '503'],
  ])('is %s', async (_label, status, expected, message) => {
    const gmail = createFakeGmail();
    const cursor = gmail.historyId();
    for (const id of ['m1', 'm2', 'm3']) gmail.addMessage({ id, time: '2026-12-02T10:00:00Z' });
    const token = createFakeGoogleToken({ accessToken: FAKE_ACCESS_TOKEN, expiresInSeconds: 3600 });
    const clock = { now: 0 };
    const store = createMemorySecretStore();
    writeGmailCredential(store, 'me@example.com', { ...FAKE_CLIENT, refreshToken: FAKE_REFRESH_TOKEN });
    let gmailCalls = 0;
    const source = createGmailSource({
      id: 'mail',
      getAccessToken: createGmailTokenProvider({
        account: 'me@example.com',
        openStore: () => store,
        fetch: token.fetch,
        now: () => clock.now,
      }),
      // Expire the token and break its refresh once the read has listed the messages.
      fetch: (url, init) => {
        gmailCalls += 1;
        if (gmailCalls === 3) {
          clock.now = 3_600_000;
          token.refuse('invalid_grant', status);
        }
        return gmail.fetch(url, init);
      },
    });

    const read = await source.read(buildEntry(cursor), START);

    expect(read).toMatchObject({ status: expected, error: expect.stringContaining(message) });
    expect(token.requests).toHaveLength(2);
  });

  it('is unreadable when the token cannot be obtained', async () => {
    const source = createGmailSource({
      id: 'mail',
      getAccessToken: () => Promise.reject(new Error('no refresh token')),
      fetch: createFakeGmail().fetch,
    });

    await expect(source.read(undefined, START)).resolves.toStrictEqual({
      status: 'unreadable',
      items: [],
      error: 'no refresh token',
    });
  });
});

// region | Helpers

/** Returns a state entry whose cursor is the given history id. */
function buildEntry(cursor: string): SourceState {
  return { cursor, watermark: START, readAt: '2026-12-01T00:00:00Z' };
}

/** Creates a source `mail` over the fake mailbox with the token that it accepts. */
function createSource(gmail: FakeGmail) {
  return createGmailSource({
    id: 'mail',
    getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN),
    fetch: gmail.fetch,
  });
}

/** Runs a read under fake timers, running every timer until the read settles, so that its retries do not wait. */
async function readWithFakeTimers<T>(read: () => Promise<T>): Promise<T> {
  vi.useFakeTimers();
  try {
    const pending = read();
    await vi.runAllTimersAsync();
    return await pending;
  } finally {
    vi.useRealTimers();
  }
}

// endregion | Helpers
