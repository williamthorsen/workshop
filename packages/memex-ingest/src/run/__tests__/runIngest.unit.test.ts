import fs from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createFakeCommitter } from '../../commit/test-utils/createFakeCommitter.ts';
import { createFeedSources } from '../../feed/createFeedSources.ts';
import { LOCK_PATH, StateLockHeldError } from '../../lock/acquireStateLock.ts';
import type { Judge, Source, SourceRead } from '../../model/types.ts';
import { STATE_PATH } from '../../state/readIngestState.ts';
import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import { type IngestEffects, runIngest } from '../runIngest.ts';

const NOW = new Date('2026-12-02T12:00:00Z');
const CONFIG = 'start: 2026-12-01T00:00:00Z\nbudget: 10\nexclude-senders: ["@ads.example"]\n';

describe(runIngest, () => {
  it('passes the new items of each group to the judge in one call, oldest group first', async () => {
    using tree = createStore();
    const judge = createRecordingJudge();

    const report = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(
        renderFeed([
          buildFeedItem({ id: 'm2', group: 't1', time: '2026-12-02T09:00:00Z' }),
          buildFeedItem({ id: 'm3', group: 't2', time: '2026-12-02T08:00:00Z' }),
          buildFeedItem({ id: 'm1', group: 't1', time: '2026-12-02T10:00:00Z' }),
        ]),
      ),
      judge,
      effects: EFFECTS,
    });

    expect(judge.calls).toStrictEqual([
      { source: 'mail', group: 't2', items: ['m3'] },
      { source: 'mail', group: 't1', items: ['m2', 'm1'] },
    ]);
    expect(report).toStrictEqual({
      sources: [{ id: 'mail', status: 'complete', read: 3, new: 3, excluded: 0, recorded: 0, judged: 3 }],
      judgeCalls: 2,
      budgetExhausted: false,
      stateWritten: true,
      writes: [],
      proposals: [],
      rejections: [],
      commits: [{ hash: expect.any(String), paths: ['ingest/state.json'] }],
      restorations: [],
      judgeFailures: [],
      triageSkips: [],
      triageFailures: [],
      contextOmitted: 0,
      dryRun: false,
    });
  });

  it('judges nothing on a second run over the same items, and judges only what the feed adds', async () => {
    using tree = createStore();
    const first = [buildFeedItem({ id: 'm1' }), buildFeedItem({ id: 'm2', time: '2026-12-02T10:00:00Z' })];
    await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(renderFeed(first)),
      judge: createRecordingJudge(),
      effects: EFFECTS,
    });

    const again = createRecordingJudge();
    const report = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(renderFeed(first)),
      judge: again,
      effects: EFFECTS,
    });
    expect(again.calls).toStrictEqual([]);
    expect(report.sources[0]).toMatchObject({ read: 2, new: 0, judged: 0 });

    const more = createRecordingJudge();
    const added = [...first, buildFeedItem({ id: 'm3', time: '2026-12-02T10:00:00Z' })];
    await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(renderFeed(added)),
      judge: more,
      effects: EFFECTS,
    });
    expect(more.calls).toStrictEqual([{ source: 'mail', group: 't1', items: ['m3'] }]);
  });

  it('never passes an excluded sender to the judge, and does not read it as new again', async () => {
    using tree = createStore();
    const feed = renderFeed([
      buildFeedItem({ id: 'ad', sender: 'Deals <promo@ADS.example>' }),
      buildFeedItem({ id: 'm1', group: 't2' }),
    ]);
    const judge = createRecordingJudge();

    const report = await runIngest({ storeDir: tree.dir, sources: createFeedSources(feed), judge, effects: EFFECTS });

    expect(judge.calls.flatMap((call) => call.items)).toStrictEqual(['m1']);
    expect(report.sources[0]).toMatchObject({ new: 2, excluded: 1, judged: 1 });
    const second = await runIngest({ storeDir: tree.dir, sources: createFeedSources(feed), judge, effects: EFFECTS });
    expect(second.sources[0]).toMatchObject({ new: 0, excluded: 0 });
  });

  it('never passes an item with an excluded label to the judge, and does not read it as new again', async () => {
    using tree = createStore('start: 2026-12-01T00:00:00Z\nbudget: 10\nexclude-labels: [CATEGORY_PROMOTIONS]\n');
    const feed = renderFeed([
      buildFeedItem({ id: 'ad', labels: ['INBOX', 'category_promotions'] }),
      buildFeedItem({ id: 'm1', group: 't2', labels: ['INBOX'] }),
    ]);
    const judge = createRecordingJudge();

    const report = await runIngest({ storeDir: tree.dir, sources: createFeedSources(feed), judge, effects: EFFECTS });

    expect(judge.calls.flatMap((call) => call.items)).toStrictEqual(['m1']);
    expect(report.sources[0]).toMatchObject({ new: 2, excluded: 1, judged: 1 });
    const second = await runIngest({ storeDir: tree.dir, sources: createFeedSources(feed), judge, effects: EFFECTS });
    expect(second.sources[0]).toMatchObject({ new: 0, excluded: 0 });
  });

  it('starts a source without an entry from its configured start, and records one entry per source id', async () => {
    using tree = createStore(
      'start: 2026-12-01T00:00:00Z\nbudget: 10\nsources:\n  chat:\n    start: 2026-12-02T09:30:00Z\n',
    );
    const judge = createRecordingJudge();

    await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(
        renderFeed([
          buildFeedItem({ source: 'mail', id: 'old', time: '2026-11-30T09:00:00Z' }),
          buildFeedItem({ source: 'mail', id: 'm1' }),
          buildFeedItem({ source: 'chat', id: 'early', time: '2026-12-02T09:00:00Z' }),
          buildFeedItem({ source: 'chat', id: 'c1' }),
          { source: 'mail', status: 'complete', cursor: 'h7' },
        ]),
      ),
      judge,
      effects: EFFECTS,
    });

    expect(judge.calls.flatMap((call) => call.items).toSorted()).toStrictEqual(['c1', 'm1']);
    expect(readState(tree.dir)).toStrictEqual({
      version: 1,
      sources: {
        chat: {
          cursor: null,
          watermark: { time: '2026-12-02T10:00:00Z', items: [{ id: 'c1', time: '2026-12-02T10:00:00Z' }] },
          'read-at': NOW.toISOString(),
        },
        mail: {
          cursor: 'h7',
          watermark: { time: '2026-12-02T10:00:00Z', items: [{ id: 'm1', time: '2026-12-02T10:00:00Z' }] },
          'read-at': NOW.toISOString(),
        },
      },
    });
  });

  it("passes a source its configured start without an entry, and its entry's watermark once it has one", async () => {
    using tree = createStore(
      'start: 2026-12-01T00:00:00Z\nbudget: 10\nsources:\n  mail:\n    start: 2026-12-02T08:00:00Z\n',
    );
    const starts: unknown[] = [];
    const source: Source = {
      id: 'mail',
      read: (_entry, start) => {
        starts.push(start);
        return Promise.resolve({ status: 'complete', items: [buildItem('m1')] });
      },
    };

    await runIngest({ storeDir: tree.dir, sources: [source], judge: createRecordingJudge(), effects: EFFECTS });
    await runIngest({ storeDir: tree.dir, sources: [source], judge: createRecordingJudge(), effects: EFFECTS });

    expect(starts).toStrictEqual([
      { time: '2026-12-02T08:00:00Z', items: [] },
      { time: '2026-12-02T10:00:00Z', items: [{ id: 'm1', time: '2026-12-02T10:00:00Z' }] },
    ]);
  });

  it('keeps the entry of a source that cannot be read, and reports it', async () => {
    using tree = createStore();
    await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(renderFeed([buildFeedItem()])),
      judge: createRecordingJudge(),
      effects: EFFECTS,
    });
    const before = readState(tree.dir);
    const broken: Source = { id: 'mail', read: () => Promise.reject(new Error('token expired')) };

    const report = await runIngest({
      storeDir: tree.dir,
      sources: [broken, ...createFeedSources(renderFeed([{ source: 'chat', status: 'unreadable', error: 'offline' }]))],
      judge: createRecordingJudge(),
      effects: EFFECTS,
    });

    expect(report.sources).toStrictEqual([
      {
        id: 'mail',
        status: 'unreadable',
        read: 0,
        new: 0,
        excluded: 0,
        recorded: 0,
        judged: 0,
        error: 'token expired',
      },
      { id: 'chat', status: 'unreadable', read: 0, new: 0, excluded: 0, recorded: 0, judged: 0, error: 'offline' },
    ]);
    expect(readState(tree.dir)).toStrictEqual(before);
  });

  it('judges the items of an incomplete read, keeps its entry, and names it in the report', async () => {
    using tree = createStore();
    await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(
        renderFeed([
          buildFeedItem({ id: 'm0', time: '2026-12-02T08:00:00Z' }),
          { source: 'mail', status: 'complete', cursor: 'h1' },
        ]),
      ),
      judge: createRecordingJudge(),
      effects: EFFECTS,
    });
    const before = readState(tree.dir);
    const judge = createRecordingJudge();
    const partial: Source = {
      id: 'mail',
      read: () => Promise.resolve({ status: 'incomplete', items: [buildItem('m1')], cursor: 'h2' }),
    };

    const report = await runIngest({ storeDir: tree.dir, sources: [partial], judge, effects: EFFECTS });

    expect(judge.calls).toStrictEqual([{ source: 'mail', group: 't1', items: ['m1'] }]);
    expect(report.sources[0]).toMatchObject({ id: 'mail', status: 'incomplete', judged: 1 });
    expect(readState(tree.dir)).toStrictEqual(before);
  });

  it('stops at the budget, keeps the cursor of the unfinished source, and resumes with the groups it did not reach', async () => {
    using tree = createStore('start: 2026-12-01T00:00:00Z\nbudget: 2\n');
    const feed = renderFeed([
      buildFeedItem({ id: 'a1', group: 'a', time: '2026-12-02T08:00:00Z' }),
      buildFeedItem({ id: 'b1', group: 'b', time: '2026-12-02T09:00:00Z' }),
      buildFeedItem({ id: 'a2', group: 'a', time: '2026-12-02T11:00:00Z' }),
      buildFeedItem({ id: 'c1', group: 'c', time: '2026-12-02T10:00:00Z' }),
      buildFeedItem({ id: 'c2', group: 'c', time: '2026-12-02T11:30:00Z' }),
      { source: 'mail', status: 'complete', cursor: 'h9' },
    ]);
    const first = createRecordingJudge();

    const report = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(feed),
      judge: first,
      effects: EFFECTS,
    });

    expect(first.calls.map((call) => call.group)).toStrictEqual(['a', 'b']);
    expect(report).toMatchObject({ judgeCalls: 2, budgetExhausted: true, stateWritten: true });
    expect(report.sources[0]).toMatchObject({ status: 'unfinished', judged: 3 });
    expect(readState(tree.dir)).toMatchObject({ sources: { mail: { cursor: null, 'read-at': null } } });

    const second = createRecordingJudge();
    const resumed = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(feed),
      judge: second,
      effects: EFFECTS,
    });

    expect(second.calls).toStrictEqual([{ source: 'mail', group: 'c', items: ['c1', 'c2'] }]);
    expect(resumed.sources[0]).toMatchObject({ status: 'complete' });
    expect(readState(tree.dir)).toMatchObject({ sources: { mail: { cursor: 'h9', 'read-at': NOW.toISOString() } } });
  });

  it('judges an item of an exact read that the watermark does not list, whatever its time', async () => {
    using tree = createStore();
    await runIngest({
      storeDir: tree.dir,
      sources: [createFixedSource({ status: 'complete', items: [buildItem('m1')], cursor: 'h1' })],
      judge: createRecordingJudge(),
      effects: EFFECTS,
    });
    const late = { ...buildItem('late'), time: '2026-12-02T09:00:00Z' };

    const timed = createRecordingJudge();
    await runIngest({
      storeDir: tree.dir,
      sources: [createFixedSource({ status: 'complete', items: [late] })],
      judge: timed,
      effects: EFFECTS,
    });
    const exact = createRecordingJudge();
    await runIngest({
      storeDir: tree.dir,
      sources: [createFixedSource({ status: 'complete', items: [buildItem('m1'), late], exact: true })],
      judge: exact,
      effects: EFFECTS,
    });

    expect(timed.calls).toStrictEqual([]);
    expect(exact.calls.flatMap((call) => call.items)).toStrictEqual(['late']);
  });

  it('judges no item of a finished read again when the next exact read returns it, whatever its time', async () => {
    using tree = createStore();
    const older = { ...buildItem('older'), group: 'a', time: '2026-12-02T08:00:00Z' };
    const newer = { ...buildItem('newer'), group: 'b', time: '2026-12-02T09:00:00Z' };
    await runIngest({
      storeDir: tree.dir,
      sources: [createFixedSource({ status: 'complete', items: [older, newer], cursor: 'h1' })],
      judge: createRecordingJudge(),
      effects: EFFECTS,
    });

    const judge = createRecordingJudge();
    await runIngest({
      storeDir: tree.dir,
      sources: [createFixedSource({ status: 'complete', items: [older, newer], cursor: 'h2', exact: true })],
      judge,
      effects: EFFECTS,
    });

    expect(judge.calls).toStrictEqual([]);
  });

  it('after a budget stop in an exact read, judges no handled item again when the read resumes', async () => {
    using tree = createStore('start: 2026-12-01T00:00:00Z\nbudget: 1\n');
    const items = [
      { ...buildItem('a1'), group: 'a', time: '2026-12-02T08:00:00Z' },
      { ...buildItem('b1'), group: 'b', time: '2026-12-02T09:00:00Z' },
      { ...buildItem('a2'), group: 'a', time: '2026-12-02T11:00:00Z' },
    ];
    const source = createFixedSource({ status: 'complete', items, cursor: 'h2', exact: true });

    const first = createRecordingJudge();
    await runIngest({ storeDir: tree.dir, sources: [source], judge: first, effects: EFFECTS });
    const second = createRecordingJudge();
    await runIngest({ storeDir: tree.dir, sources: [source], judge: second, effects: EFFECTS });

    expect(first.calls.flatMap((call) => call.items)).toStrictEqual(['a1', 'a2']);
    expect(second.calls.flatMap((call) => call.items)).toStrictEqual(['b1']);
    expect(readState(tree.dir)).toMatchObject({ sources: { mail: { cursor: 'h2' } } });
  });

  it('leaves the state file unchanged when nothing is new, until a read time is older than the configured age', async () => {
    using tree = createStore('start: 2026-12-01T00:00:00Z\nbudget: 10\nread-time-max-age: 1h\n');
    const feed = renderFeed([buildFeedItem()]);
    await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(feed),
      judge: createRecordingJudge(),
      effects: EFFECTS,
    });
    const before = fs.readFileSync(path.join(tree.dir, STATE_PATH), 'utf8');

    const soon = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(feed),
      judge: createRecordingJudge(),
      effects: { ...EFFECTS, now: () => new Date('2026-12-02T13:00:00Z') },
    });
    expect(soon.stateWritten).toBe(false);
    expect(fs.readFileSync(path.join(tree.dir, STATE_PATH), 'utf8')).toBe(before);

    const later = await runIngest({
      storeDir: tree.dir,
      sources: createFeedSources(feed),
      judge: createRecordingJudge(),
      effects: { ...EFFECTS, now: () => new Date('2026-12-02T13:00:01Z') },
    });
    expect(later.stateWritten).toBe(true);
    expect(readState(tree.dir)).toMatchObject({ sources: { mail: { 'read-at': '2026-12-02T13:00:01.000Z' } } });
  });

  it('does not run while another run holds the lock', async () => {
    using tree = createStore();
    let release: () => void = () => undefined;
    const blocking: Judge = { judge: () => new Promise((resolve) => (release = () => resolve([]))) };
    const sources = createFeedSources(renderFeed([buildFeedItem()]));
    const holding = runIngest({ storeDir: tree.dir, sources, judge: blocking, effects: EFFECTS });
    await waitFor(() => fs.existsSync(path.join(tree.dir, LOCK_PATH)));
    const judge = createRecordingJudge();

    await expect(runIngest({ storeDir: tree.dir, sources, judge, effects: { ...EFFECTS, pid: 2 } })).rejects.toThrow(
      StateLockHeldError,
    );
    expect(judge.calls).toStrictEqual([]);
    release();
    await holding;
    expect(fs.existsSync(path.join(tree.dir, LOCK_PATH))).toBe(false);
  });

  it('reports a stale lock that it reclaimed', async () => {
    using tree = createStore();
    fs.writeFileSync(
      path.join(tree.dir, LOCK_PATH),
      JSON.stringify({ pid: 99, host: 'here', 'started-at': 'earlier' }),
    );

    const report = await runIngest({
      storeDir: tree.dir,
      sources: [],
      judge: createRecordingJudge(),
      effects: { ...EFFECTS, isProcessRunning: () => false },
    });

    expect(report.lockReclaimed).toStrictEqual({ pid: 99, host: 'here', startedAt: 'earlier' });
  });

  it('leaves the state unchanged and releases the lock when the judge throws', async () => {
    using tree = createStore();
    const failing: Judge = { judge: () => Promise.reject(new Error('model unavailable')) };

    await expect(
      runIngest({
        storeDir: tree.dir,
        sources: createFeedSources(renderFeed([buildFeedItem()])),
        judge: failing,
        effects: EFFECTS,
      }),
    ).rejects.toThrow('model unavailable');
    expect(tree.list('ingest')).toStrictEqual(['config.yaml']);
  });
});

// region | Helpers

const EFFECTS: Partial<IngestEffects> = {
  pid: 1,
  host: 'here',
  now: () => NOW,
  isProcessRunning: () => true,
  committer: createFakeCommitter(),
};

/** Returns an item of source `mail` and group `t1` at 10:00 on 2 December 2026. */
function buildItem(id: string) {
  return {
    source: 'mail',
    id,
    group: 't1',
    time: '2026-12-02T10:00:00Z',
    sender: 'ann@example.com',
    labels: [],
    text: '',
  };
}

/** Returns a source `mail` whose every read returns the given read. */
function createFixedSource(read: SourceRead): Source {
  return { id: 'mail', read: () => Promise.resolve(read) };
}

/** Returns a judge that records each call's source, group, and item ids, and returns no actions. */
function createRecordingJudge(): Judge & { calls: { source: string; group: string; items: string[] }[] } {
  const calls: { source: string; group: string; items: string[] }[] = [];
  return {
    calls,
    judge: ({ group }) => {
      calls.push({ source: group.source, group: group.id, items: group.items.map((item) => item.id) });
      return Promise.resolve([]);
    },
  };
}

/** Creates a temporary store with the given ingestion config. */
function createStore(config = CONFIG) {
  return createTempTree({ 'ingest/config.yaml': config });
}

/** Reads and parses the state file of the store at `dir`. */
function readState(dir: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(dir, STATE_PATH), 'utf8'));
}

/** Resolves once the condition holds, checking on each turn of the event loop. */
async function waitFor(condition: () => boolean): Promise<void> {
  while (!condition()) await new Promise((resolve) => setImmediate(resolve));
}

// endregion | Helpers
