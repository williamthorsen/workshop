import fs from 'node:fs';
import path from 'node:path';

import { type Finding, openStores, type StoreSet } from '@williamthorsen/memex';
import { describe, expect, it, vi } from 'vitest';

import type { CommandOutcome } from '../../commit/CommandRunner.ts';
import { IngestCommitError } from '../../commit/IngestCommitError.ts';
import { createFakeCommandRunner, type FakeCommandRunner } from '../../commit/test-utils/createFakeCommandRunner.ts';
import { createFakeCommitter, type FakeCommitter } from '../../commit/test-utils/createFakeCommitter.ts';
import { createFeedSources } from '../../feed/createFeedSources.ts';
import { JudgeOutputError } from '../../judge/JudgeOutputError.ts';
import type { Action, Judge, JudgeRequest } from '../../model/types.ts';
import { STATE_PATH } from '../../state/readIngestState.ts';
import { createIngestStore, renderRecordFile, WRITING_CONFIG } from '../../test-utils/createIngestStore.ts';
import { buildFeedItem, renderFeed } from '../../test-utils/feed-lines.ts';
import { runIngest } from '../runIngest.ts';

const ANN = '01JH0000000000000000000003';
const ANN_PATH = 'records/people/ann--01JH0000000000000000000003.md';
const ANN_FILE = {
  [ANN_PATH]: renderRecordFile({
    id: ANN,
    'record-type': 'entity',
    kind: 'person',
    title: 'Ann',
    'created-at': '2026-01-01',
    contacts: [{ kind: 'email', value: 'ann@example.com' }],
  }),
};
const PAYMENT = { 'record-type': 'task', kind: 'payment', title: 'Pay the invoice', status: 'open' };
const AFTER_COMMIT_CONFIG = `${WRITING_CONFIG}after-commit: [git, push, --quiet]\n`;
const TWO_GROUPS = [
  buildFeedItem({ id: 'm1', group: 't1', time: '2026-12-02T09:00:00Z' }),
  buildFeedItem({ id: 'm2', group: 't2', time: '2026-12-02T10:00:00Z' }),
];

describe('runIngest commits', () => {
  it('refuses a store outside a git work tree before calling the judge', async () => {
    using tree = createIngestStore();
    const judge = createPaymentJudge();

    await expect(run(tree.dir, TWO_GROUPS, judge, createFakeCommitter({ workTree: false }))).rejects.toThrow(
      IngestCommitError,
    );
    expect(judge.requests).toHaveLength(0);
  });

  it('refuses a state file with uncommitted changes before calling the judge', async () => {
    using tree = createIngestStore();
    const judge = createPaymentJudge();

    await expect(run(tree.dir, TWO_GROUPS, judge, createFakeCommitter({ changed: [STATE_PATH] }))).rejects.toThrow(
      `${STATE_PATH} has uncommitted changes`,
    );
    expect(judge.requests).toHaveLength(0);
  });

  it('commits each group with its own files and the state as advanced through that group', async () => {
    using tree = createIngestStore();
    const states: unknown[] = [];
    const committer = createFakeCommitter({
      onCommit: () => {
        states.push(readState(tree.dir));
      },
    });

    const report = await run(tree.dir, TWO_GROUPS, createPaymentJudge(), committer);

    const filesOf = (group: string) =>
      report.writes.filter((write) => write.group === group).map((write) => write.path);
    expect(committer.commits).toStrictEqual([
      { paths: [...filesOf('t1'), STATE_PATH], message: 'memex-ingest: 1 record from mail group t1' },
      { paths: [...filesOf('t2'), STATE_PATH], message: 'memex-ingest: 1 record from mail group t2' },
    ]);
    expect(states).toHaveLength(2);
    expect(states[0]).toHaveProperty('sources.mail.watermark', { time: '2026-12-02T10:00:00Z', items: [] });
    expect(states[1]).toHaveProperty('sources.mail.watermark', {
      time: '2026-12-02T10:00:00Z',
      items: [
        { id: 'm1', time: '2026-12-02T09:00:00Z' },
        { id: 'm2', time: '2026-12-02T10:00:00Z' },
      ],
    });
    expect(report.commits.map((commit) => commit.group)).toStrictEqual(['t1', 't2']);
  });

  it('does not commit a group that wrote nothing, and commits its advance of the state alone at the end', async () => {
    using tree = createIngestStore();
    const committer = createFakeCommitter();
    const judge = createJudge(({ group }) => [
      { action: 'propose', items: group.items.map((item) => item.id), summary: 'nothing to record' },
    ]);

    await run(tree.dir, TWO_GROUPS, judge, committer);

    expect(committer.commits).toStrictEqual([{ paths: [STATE_PATH], message: 'memex-ingest: advance state' }]);
  });

  it('rejects an update whose record file has uncommitted changes, and writes the rest of the group', async () => {
    using tree = createIngestStore({ files: ANN_FILE });
    const committer = createFakeCommitter({ changed: [ANN_PATH] });
    const judge = createJudge(() => [
      { action: 'update', items: ['m1'], id: ANN, fields: { title: 'Ann Smith' } },
      { action: 'create', items: ['m1'], fields: PAYMENT },
    ]);

    const report = await run(tree.dir, [buildFeedItem()], judge, committer);

    expect(report.rejections).toStrictEqual([
      {
        action: 'update',
        source: 'mail',
        group: 't1',
        items: ['m1'],
        reason: `${ANN_PATH} has uncommitted changes`,
      },
    ]);
    expect(report.writes.map((write) => write.recordType)).toStrictEqual(['document', 'task']);
    expect(fs.readFileSync(tree.resolve(ANN_PATH), 'utf8')).toBe(ANN_FILE[ANN_PATH]);
  });

  it('restores a group whose files fail validation, reports it, and judges it again on the next run', async () => {
    using tree = createIngestStore({ files: ANN_FILE });
    const committer = createFakeCommitter();
    const judge = createJudge(({ group }) => [
      { action: 'update', items: ['m1'], id: ANN, fields: { title: 'Ann Smith' } },
      { action: 'create', items: group.items.map((item) => item.id), fields: PAYMENT },
    ]);
    using validate = await failValidationOn('records/people/');

    const report = await run(tree.dir, [buildFeedItem()], judge, committer);

    expect(report.restorations).toStrictEqual([
      { source: 'mail', group: 't1', items: ['m1'], findings: [`${ANN_PATH}: an injected error`] },
    ]);
    expect(report.writes).toStrictEqual([]);
    expect(committer.commits).toStrictEqual([{ paths: [STATE_PATH], message: 'memex-ingest: advance state' }]);
    expect(fs.readFileSync(tree.resolve(ANN_PATH), 'utf8')).toBe(ANN_FILE[ANN_PATH]);
    expect(listRecordFiles(tree.dir)).toStrictEqual([ANN_PATH]);

    validate.mockRestore();
    await run(tree.dir, [buildFeedItem()], judge, committer);
    expect(judge.requests).toHaveLength(2);
  });

  it('reports a group whose judgment output is invalid, commits the other groups, and judges it again next run', async () => {
    using tree = createIngestStore();
    const committer = createFakeCommitter();
    const items = [...TWO_GROUPS, buildFeedItem({ id: 'm3', group: 't3', time: '2026-12-02T11:00:00Z' })];
    let failing = true;
    const judge = createJudge(({ group }) => {
      if (failing && group.id === 't2') throw new JudgeOutputError('the reply is not JSON');
      return [{ action: 'create', items: group.items.map((item) => item.id), fields: PAYMENT }];
    });

    const report = await run(tree.dir, items, judge, committer);

    expect(report.judgeFailures).toStrictEqual([
      { source: 'mail', group: 't2', items: ['m2'], reason: 'the reply is not JSON' },
    ]);
    expect(report.judgeCalls).toBe(3);
    expect(report.sources[0]).toMatchObject({ status: 'unfinished', judged: 3 });
    expect(committer.commits.map((commit) => commit.message)).toStrictEqual([
      'memex-ingest: 1 record from mail group t1',
      'memex-ingest: 1 record from mail group t3',
    ]);

    failing = false;
    await run(tree.dir, items, judge, committer);
    expect(judge.requests.slice(3).map((request) => request.group.id)).toStrictEqual(['t2']);
  });

  it('restores the group and the state when its commit fails, and ends the run', async () => {
    using tree = createIngestStore();
    const judge = createPaymentJudge();

    await expect(run(tree.dir, TWO_GROUPS, judge, createFakeCommitter({ failCommit: true }))).rejects.toThrow(
      /^memex-ingest: 1 record from mail group t1: the commit failed: /,
    );
    expect(judge.requests).toHaveLength(1);
    expect(listRecordFiles(tree.dir)).toStrictEqual([]);
    expect(fs.existsSync(tree.resolve(STATE_PATH))).toBe(false);
  });

  it('checks the store for uncommitted changes in a dry run, and commits nothing', async () => {
    using tree = createIngestStore({ files: ANN_FILE });
    const committer = createFakeCommitter({ changed: [ANN_PATH] });
    const judge = createJudge(() => [{ action: 'update', items: ['m1'], id: ANN, fields: { title: 'Ann Smith' } }]);

    const report = await run(tree.dir, [buildFeedItem()], judge, committer, { dryRun: true });

    expect(report.rejections.map((rejection) => rejection.reason)).toStrictEqual([
      `${ANN_PATH} has uncommitted changes`,
    ]);
    expect(committer.commits).toStrictEqual([]);
  });

  describe('after-commit', () => {
    it('runs the command in the store after each commit, the commit of the state alone included', async () => {
      using tree = createIngestStore({ config: AFTER_COMMIT_CONFIG });
      const runner = createFakeCommandRunner();
      const judge = createJudge(({ group }) =>
        group.id === 't1'
          ? [{ action: 'create', items: ['m1'], fields: PAYMENT }]
          : [{ action: 'propose', items: ['m2'], summary: 'nothing to record' }],
      );

      const report = await run(tree.dir, TWO_GROUPS, judge, createFakeCommitter(), { runner });

      expect(report.commits.map((commit) => commit.paths.at(-1))).toStrictEqual([STATE_PATH, STATE_PATH]);
      expect(runner.calls).toStrictEqual([
        { argv: ['git', 'push', '--quiet'], cwd: tree.dir },
        { argv: ['git', 'push', '--quiet'], cwd: tree.dir },
      ]);
    });

    it('does not run the command in a dry run', async () => {
      using tree = createIngestStore({ config: AFTER_COMMIT_CONFIG });
      const runner = createFakeCommandRunner();

      await run(tree.dir, TWO_GROUPS, createPaymentJudge(), createFakeCommitter(), { dryRun: true, runner });

      expect(runner.calls).toStrictEqual([]);
    });

    it('does not run any command when the config does not set one', async () => {
      using tree = createIngestStore();
      const runner = createFakeCommandRunner();

      await run(tree.dir, TWO_GROUPS, createPaymentJudge(), createFakeCommitter(), { runner });

      expect(runner.calls).toStrictEqual([]);
    });

    it('ends the run when the command fails, keeping the commit and leaving the next group unjudged', async () => {
      using tree = createIngestStore({ config: AFTER_COMMIT_CONFIG });
      const judge = createPaymentJudge();
      const committed: string[] = [];
      const committer = createFakeCommitter({
        onCommit: () => {
          committed.push(fs.readFileSync(tree.resolve(STATE_PATH), 'utf8'));
        },
      });
      const runner = createFakeCommandRunner([
        { status: 'exited', code: 1, stderr: 'To origin\n ! [rejected] main -> main (fetch first)\n\n' },
      ]);

      const failure = run(tree.dir, TWO_GROUPS, judge, committer, { runner });

      await expect(failure).rejects.toThrow(IngestCommitError);
      await expect(failure).rejects.toThrow(
        'memex-ingest: 1 record from mail group t1: after-commit command git push --quiet exited with code 1 after ' +
          'commit 0000001\n  To origin\n   ! [rejected] main -> main (fetch first)',
      );
      expect(judge.requests).toHaveLength(1);
      expect(committer.commits).toHaveLength(1);
      expect(listRecordFiles(tree.dir)).toHaveLength(2);
      expect(fs.readFileSync(tree.resolve(STATE_PATH), 'utf8')).toBe(committed[0]);
    });

    it.each<[string, CommandOutcome, string]>([
      ['a signal', { status: 'signaled', signal: 'SIGKILL', stderr: '' }, 'was killed by SIGKILL'],
      ['a timeout', { status: 'timed-out', stderr: '' }, 'timed out after commit'],
      ['a command that cannot start', { status: 'errored', error: 'spawn git ENOENT', stderr: '' }, 'failed: spawn'],
    ])('ends the run on %s', async (_label, outcome, ending) => {
      using tree = createIngestStore({ config: AFTER_COMMIT_CONFIG });
      const runner = createFakeCommandRunner([outcome]);

      await expect(run(tree.dir, TWO_GROUPS, createPaymentJudge(), createFakeCommitter(), { runner })).rejects.toThrow(
        `git push --quiet ${ending}`,
      );
    });
  });
});

// region | Helpers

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

/**
 * Makes memex's validation also report an error on each file under `prefix`, because every record that memex writes
 * passes the checks that validation runs, so a real error cannot be produced through a write.
 */
async function failValidationOn(prefix: string) {
  using tree = createIngestStore();
  const prototype: StoreSet = Object.getPrototypeOf(await openStores([tree.dir]));
  // eslint-disable-next-line vitest/unbound-method -- called below with the spied instance as `this`.
  const original = prototype.validate;
  return vi.spyOn(prototype, 'validate').mockImplementation(async function (this: StoreSet) {
    const findings: Finding[] = await original.call(this);
    const injected = this.list()
      .filter((record) => record.path.startsWith(prefix))
      .map((record) => ({
        code: 'injected',
        severity: 'error' as const,
        path: record.path,
        message: 'an injected error',
      }));
    return [...findings, ...injected];
  });
}

/** Lists the record files of a store, relative to its root. */
function listRecordFiles(storeDir: string): string[] {
  const root = path.join(storeDir, 'records');
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(storeDir, path.join(entry.parentPath, entry.name)))
    .toSorted();
}

/** Reads the store's state file as JSON. */
function readState(storeDir: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(storeDir, STATE_PATH), 'utf8'));
}

/** Runs the loop once over a feed of the given items with the given committer and command runner. */
async function run(
  storeDir: string,
  items: readonly unknown[],
  judge: Judge,
  committer: FakeCommitter,
  options: { readonly dryRun?: boolean; readonly runner?: FakeCommandRunner } = {},
) {
  const { dryRun = false, runner = createFakeCommandRunner() } = options;
  return runIngest({
    storeDir,
    sources: createFeedSources(renderFeed(items)),
    judge,
    dryRun,
    effects: {
      pid: 1,
      host: 'here',
      now: () => new Date('2026-12-02T12:00:00Z'),
      isProcessRunning: () => true,
      committer,
      commandRunner: runner,
    },
  });
}

// endregion | Helpers
