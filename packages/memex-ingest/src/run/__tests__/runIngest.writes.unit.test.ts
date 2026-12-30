import fs from 'node:fs';
import path from 'node:path';

import { openStores } from '@williamthorsen/memex';
import { describe, expect, it } from 'vitest';

import { createFakeCommitter } from '../../commit/test-utils/createFakeCommitter.ts';
import { createFeedSources } from '../../feed/createFeedSources.ts';
import type { Action, Judge, JudgeRequest } from '../../model/types.ts';
import { STATE_PATH } from '../../state/readIngestState.ts';
import { createIngestStore, renderRecordFile } from '../../test-utils/createIngestStore.ts';
import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import { type IngestEffects, runIngest } from '../runIngest.ts';

const EFFECTS: Partial<IngestEffects> = {
  pid: 1,
  host: 'here',
  now: () => new Date('2026-12-02T12:00:00Z'),
  isProcessRunning: () => true,
  committer: createFakeCommitter(),
};
const ANN = '01JH0000000000000000000003';
const ANN_FILE = {
  'records/people/ann--01JH0000000000000000000003.md': renderRecordFile({
    id: ANN,
    'record-type': 'entity',
    kind: 'person',
    title: 'Ann',
    'created-at': '2026-01-01',
    contacts: [{ kind: 'email', value: 'ann@example.com' }],
  }),
};
const PAYMENT = { 'record-type': 'task', kind: 'payment', title: 'Pay the invoice', status: 'open' };

describe('runIngest writes', () => {
  it('updates the task that an earlier run created when a follow-up arrives in the same group', async () => {
    using tree = createIngestStore({ files: ANN_FILE });
    await run(tree.dir, [buildFeedItem({ id: 'm1' })], createPaymentJudge());

    const judge = createJudge(({ context }) => {
      const task = context.find((record) => record.fields['record-type'] === 'task');
      if (task === undefined) return [{ action: 'create', items: ['m2'], fields: PAYMENT }];
      return [closeTask(task.id, 'm2')];
    });
    const report = await run(
      tree.dir,
      [buildFeedItem({ id: 'm1' }), buildFeedItem({ id: 'm2', time: '2026-12-02T11:00:00Z' })],
      judge,
    );

    expect(judge.requests.map((request) => request.group.items.map((item) => item.id))).toStrictEqual([['m2']]);
    expect(report.rejections).toStrictEqual([]);
    const stores = await openStores([tree.dir]);
    const tasks = stores.list({ recordType: 'task' });
    expect(tasks.map((task) => task.fields['status'])).toStrictEqual(['done']);
    await expect(stores.validate()).resolves.toStrictEqual([]);
  });

  it("reaches an open task through the sender's entity when a follow-up arrives in another group", async () => {
    using tree = createIngestStore({ files: ANN_FILE });
    await run(
      tree.dir,
      [buildFeedItem({ id: 'm1' })],
      createJudge(() => [
        { action: 'create', items: ['m1'], fields: { ...PAYMENT, participants: [{ entity: `ann--${ANN}` }] } },
      ]),
    );

    const judge = createJudge(({ context }) => {
      const task = context.find((record) => record.fields['record-type'] === 'task');
      return task === undefined ? [] : [closeTask(task.id, 'm2')];
    });
    await run(
      tree.dir,
      [buildFeedItem({ id: 'm1' }), buildFeedItem({ id: 'm2', group: 't2', time: '2026-12-02T11:00:00Z' })],
      judge,
    );

    expect(judge.requests[0]?.context.map((record) => record.fields['record-type'])).toStrictEqual(['entity', 'task']);
    const stores = await openStores([tree.dir]);
    expect(stores.list({ recordType: 'task' }).map((task) => task.fields['status'])).toStrictEqual(['done']);
  });

  it('proposes an entity for a sender whom no entity matches, and writes none', async () => {
    using tree = createIngestStore({ files: ANN_FILE });

    const report = await run(
      tree.dir,
      [
        buildFeedItem({ id: 'm1', sender: 'Bo <Bo@example.com>' }),
        buildFeedItem({ id: 'm2', group: 't2' }),
        buildFeedItem({ id: 'm3', group: 't3', sender: 'cy@example.com' }),
      ],
      createJudge(({ group }) =>
        group.id === 't3' ? [] : [{ action: 'create', items: [group.items[0]?.id ?? ''], fields: PAYMENT }],
      ),
    );

    expect(report.proposals).toStrictEqual([
      {
        origin: 'run',
        source: 'mail',
        group: 't1',
        items: ['m1'],
        summary: 'no entity has the contact bo@example.com',
        fields: { 'record-type': 'entity', contacts: [{ kind: 'email', value: 'bo@example.com' }] },
      },
    ]);
    const stores = await openStores([tree.dir]);
    expect(stores.list({ recordType: 'entity' }).map((record) => record.id)).toStrictEqual([ANN]);
  });

  it('writes nothing on a second run over the same items, also when the state was removed', async () => {
    using tree = createIngestStore({ files: ANN_FILE });
    const items = [buildFeedItem({ id: 'm1' }), buildFeedItem({ id: 'm2', group: 't2' })];
    const first = await run(tree.dir, items, createPaymentJudge());
    expect(first.writes.filter((write) => !write.evidence)).toHaveLength(2);

    const again = createPaymentJudge();
    expect((await run(tree.dir, items, again)).writes).toStrictEqual([]);

    fs.rmSync(path.join(tree.dir, STATE_PATH));
    const afterReset = createPaymentJudge();
    const report = await run(tree.dir, items, afterReset);

    expect(report.writes).toStrictEqual([]);
    expect(report.sources[0]).toMatchObject({ new: 2, recorded: 2, judged: 0 });
    expect([...again.requests, ...afterReset.requests]).toStrictEqual([]);
  });

  it('reports the writes of a dry run, and leaves the store and its state unchanged', async () => {
    using dry = createIngestStore({ files: ANN_FILE });
    using real = createIngestStore({ files: ANN_FILE });
    const items = [buildFeedItem({ id: 'm1' })];

    const report = await run(dry.dir, items, createPaymentJudge(), true);
    const expected = await run(real.dir, items, createPaymentJudge());

    const describeWrite = ({ action, recordType, items: on, evidence }: (typeof report.writes)[number]) => ({
      action,
      recordType,
      items: on,
      evidence,
    });
    expect(report.writes.map(describeWrite)).toStrictEqual(expected.writes.map(describeWrite));
    expect(report).toMatchObject({ dryRun: true, stateWritten: false });
    expect(dry.list('records')).toStrictEqual(['people']);
    expect(dry.list('ingest')).toStrictEqual(['config.yaml']);
  });

  it('reports the proposals and rejects the other actions of a run without writable kinds', async () => {
    using tree = createIngestStore({ config: 'start: 2026-12-01T00:00:00Z\nbudget: 5\n' });

    const report = await run(
      tree.dir,
      [buildFeedItem({ id: 'm1' })],
      createJudge(() => [
        { action: 'propose', items: ['m1'], summary: 'A bill', fields: PAYMENT, body: 'Due Friday.' },
        { action: 'create', items: ['m1'], fields: PAYMENT },
      ]),
    );

    expect(report.proposals).toStrictEqual([
      {
        origin: 'judge',
        source: 'mail',
        group: 't1',
        items: ['m1'],
        summary: 'A bill',
        fields: PAYMENT,
        body: 'Due Friday.',
      },
    ]);
    expect(report.rejections.map((rejection) => rejection.reason)).toStrictEqual([
      'ingest/config.yaml does not list any writable kinds',
    ]);
    expect(report.writes).toStrictEqual([]);
  });
});

// region | Helpers

/** Returns an update that closes a task as done, citing the evidence record of the item. */
function closeTask(id: string, item: string): Action {
  return {
    action: 'update',
    items: [item],
    id,
    fields: { status: 'done', 'closed-at': '2026-12-02', 'closed-by': [{ 'evidence-of': item }] },
  };
}

/** Returns a judge that answers each request with the script's actions and records the requests. */
function createJudge(script: (request: JudgeRequest) => readonly Action[]): Judge & { requests: JudgeRequest[] } {
  const requests: JudgeRequest[] = [];
  return {
    requests,
    judge: (request) => {
      requests.push(request);
      return Promise.resolve(script(request));
    },
  };
}

/** Returns a judge that creates one payment task per group, resting on the group's items. */
function createPaymentJudge() {
  return createJudge(({ group }) => [{ action: 'create', items: group.items.map((item) => item.id), fields: PAYMENT }]);
}

/** Runs the loop once over a feed of the given items. */
async function run(storeDir: string, items: readonly unknown[], judge: Judge, dryRun = false) {
  return runIngest({ storeDir, sources: createFeedSources(renderFeed(items)), judge, dryRun, effects: EFFECTS });
}

// endregion | Helpers
