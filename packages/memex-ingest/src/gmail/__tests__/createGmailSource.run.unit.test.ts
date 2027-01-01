import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it, vi } from 'vitest';

import { createFakeCommitter } from '../../commit/test-utils/createFakeCommitter.ts';
import type { Judge } from '../../model/types.ts';
import { type IngestEffects, runIngest } from '../../run/runIngest.ts';
import { createGmailSource } from '../createGmailSource.ts';
import { createFakeGmail, FAKE_ACCESS_TOKEN, type FakeGmail } from '../test-utils/createFakeGmail.ts';

const CONFIG = 'start: 2026-12-01T00:00:00Z\nbudget: 10\n';

describe('runIngest over a Gmail source', () => {
  it('judges every group on a first run, and only the new messages on the next', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': CONFIG });
    const gmail = createFakeGmail();
    gmail.addMessage({ id: 'm1', threadId: 't1', time: '2026-12-02T09:00:00Z' });
    gmail.addMessage({ id: 'm2', threadId: 't2', time: '2026-12-02T10:00:00Z' });

    const first = await runOnce(tree.dir, gmail);
    gmail.addMessage({ id: 'm3', threadId: 't1', time: '2026-12-02T11:00:00Z' });
    const second = await runOnce(tree.dir, gmail);

    expect(first).toStrictEqual(['t1:m1', 't2:m2']);
    expect(second).toStrictEqual(['t1:m3']);
    expect(gmail.calls['messages.list']).toBe(1);
  });

  it('does not judge an ingested message again after Gmail reports the cursor expired', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': CONFIG });
    const gmail = createFakeGmail();
    gmail.addMessage({ id: 'm1', threadId: 't1', time: '2026-12-02T09:00:00Z' });
    gmail.addMessage({ id: 'm2', threadId: 't2', time: '2026-12-02T10:00:00Z' });
    await runOnce(tree.dir, gmail);

    gmail.addMessage({ id: 'm3', threadId: 't1', time: '2026-12-02T11:00:00Z' });
    gmail.expireHistoryBefore(gmail.historyId());
    const judged = await runOnce(tree.dir, gmail);

    expect(judged).toStrictEqual(['t1:m3']);
    expect(gmail.calls['messages.list']).toBe(2);
  });

  it('judges a message that enters the history after a newer one, though its receipt time is older', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': CONFIG });
    const gmail = createFakeGmail();
    gmail.addMessage({ id: 'newer', threadId: 't1', time: '2026-12-02T10:00:05Z' });
    await runOnce(tree.dir, gmail);

    gmail.addMessage({ id: 'older', threadId: 't2', time: '2026-12-02T10:00:02Z' });

    await expect(runOnce(tree.dir, gmail)).resolves.toStrictEqual(['t2:older']);
  });

  it('keeps excluded Gmail categories and senders from the judge', async () => {
    using tree = createTempTree({
      'ingest/config.yaml': `${CONFIG}exclude-labels: [CATEGORY_PROMOTIONS]\nexclude-senders: ["@ads.example"]\n`,
    });
    const gmail = createFakeGmail();
    gmail.addMessage({ id: 'promo', labelIds: ['INBOX', 'CATEGORY_PROMOTIONS'], time: '2026-12-02T09:00:00Z' });
    gmail.addMessage({
      id: 'ad',
      time: '2026-12-02T09:30:00Z',
      raw: 'From: Deals <deals@ads.example>\r\nSubject: Sale\r\n\r\nSale.',
    });
    gmail.addMessage({ id: 'm1', time: '2026-12-02T10:00:00Z' });

    await expect(runOnce(tree.dir, gmail)).resolves.toStrictEqual(['m1:m1']);
  });

  it('records a complete read of a backfill that exceeds the per-minute quota', async () => {
    using tree = createTempTree({ 'ingest/config.yaml': 'start: 2026-12-01T00:00:00Z\nbudget: 50\n' });
    const gmail = createFakeGmail();
    for (let index = 0; index < 25; index += 1) {
      gmail.addMessage({ id: `m${index}`, threadId: `t${index}`, time: '2026-12-02T10:00:00Z' });
    }
    gmail.setQuota({ requestsPerMinute: 20, status: 429 });
    const judge: Judge = { judge: () => Promise.resolve([]) };
    const source = createGmailSource({
      id: 'mail',
      getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN),
      fetch: gmail.fetch,
    });

    const report = await settleWithFakeTimers(() =>
      runIngest({ storeDir: tree.dir, sources: [source], judge, effects: EFFECTS }),
    );

    expect(report.sources).toMatchObject([{ id: 'mail', status: 'complete', read: 25 }]);
  });
});

// region | Helpers

const EFFECTS: Partial<IngestEffects> = {
  pid: 1,
  host: 'here',
  now: () => new Date('2026-12-02T12:00:00Z'),
  isProcessRunning: () => true,
  committer: createFakeCommitter(),
};

/** Runs the loop once over a Gmail source of the fake mailbox, and returns each judged item as `group:id`. */
async function runOnce(storeDir: string, gmail: FakeGmail): Promise<string[]> {
  const judged: string[] = [];
  const judge: Judge = {
    judge: ({ group }) => {
      judged.push(...group.items.map((item) => `${group.id}:${item.id}`));
      return Promise.resolve([]);
    },
  };
  const source = createGmailSource({
    id: 'mail',
    getAccessToken: () => Promise.resolve(FAKE_ACCESS_TOKEN),
    fetch: gmail.fetch,
  });
  await runIngest({ storeDir, sources: [source], judge, effects: EFFECTS });
  return judged;
}

/**
 * Runs work whose file I/O interleaves with timers, faking only `setTimeout` and `Date`, and alternately yields to real
 * I/O and advances fake time by a second until the work settles.
 */
async function settleWithFakeTimers<T>(work: () => Promise<T>): Promise<T> {
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
  try {
    const state = { settled: false };
    const pending = (async () => {
      try {
        return await work();
      } finally {
        state.settled = true;
      }
    })();
    while (!state.settled) {
      await new Promise((resolve) => setImmediate(resolve));
      await vi.advanceTimersByTimeAsync(1000);
    }
    return await pending;
  } finally {
    vi.useRealTimers();
  }
}

// endregion | Helpers
