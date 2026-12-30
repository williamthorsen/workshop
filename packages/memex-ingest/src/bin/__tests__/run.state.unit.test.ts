import path from 'node:path';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { createRunEffects } from '../test-utils/createRunEffects.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const MAIL = {
  cursor: 'history-42',
  watermark: { time: '2026-12-02T10:00:00Z', items: [{ id: 'm9', time: '2026-12-02T10:00:00Z' }] },
  'read-at': '2026-12-02T11:00:00Z',
};

const FEED = { cursor: null, watermark: { time: '2026-12-01T00:00:00Z', items: [] }, 'read-at': null };

describe('memex-ingest state show', () => {
  it("prints each source's id, read time, cursor, watermark time, and listed count, in id order", async () => {
    using tree = createStore({ mail: MAIL, feed: FEED });

    await expect(stateShow(tree, [])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: 'feed\t\t\t2026-12-01T00:00:00Z\t0\nmail\t2026-12-02T11:00:00Z\thistory-42\t2026-12-02T10:00:00Z\t1\n',
    });
  });

  it('under --json, prints the sources with their cursor, watermark, and readAt, keeping nulls', async () => {
    using tree = createStore({ mail: MAIL, feed: FEED });

    const result = await stateShow(tree, ['--json']);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      sources: [
        { id: 'feed', cursor: null, watermark: FEED.watermark, readAt: null },
        { id: 'mail', cursor: 'history-42', watermark: MAIL.watermark, readAt: '2026-12-02T11:00:00Z' },
      ],
    });
  });

  it('if the store has no state, prints nothing, or an empty list under --json, and succeeds', async () => {
    using tree = createTempTree({ 'store.yaml': '' });

    await expect(stateShow(tree, [])).resolves.toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
    const json = await stateShow(tree, ['--json']);
    expect(json.exitCode).toBe(0);
    expect(JSON.parse(json.stdout)).toStrictEqual({ sources: [] });
  });

  it('finds the store from a directory inside it', async () => {
    using tree = createStore({ mail: MAIL });

    const result = await runWithBuffers(['state', 'show'], createRunEffects(path.join(tree.dir, 'records')));

    expect(result.stdout).toMatch(/^mail\t/);
  });

  it('if the state is invalid, names the file and exits 1', async () => {
    using tree = createTempTree({ 'store.yaml': '', 'ingest/state.json': '{"version": 2}\n' });

    const result = await stateShow(tree, []);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^memex-ingest state show: .*ingest\/state\.json is invalid/);
    expect(result.stdout).toBe('');
  });

  it('if no directory from the working directory upward is a store, exits 2', async () => {
    using tree = createTempTree({ 'ingest/state.json': '' });

    const result = await stateShow(tree, []);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toMatch(/contains store\.yaml; run memex-ingest state show inside a store/);
  });
});

// region | Helpers

/** Creates a temporary store whose state holds the given entries. */
function createStore(sources: Record<string, unknown>): TempTree {
  return createTempTree({
    'store.yaml': '',
    'records/.keep': '',
    'ingest/state.json': `${JSON.stringify({ version: 1, sources })}\n`,
  });
}

/** Runs `memex-ingest state show` with extra arguments in the root of a temporary store. */
async function stateShow(tree: TempTree, args: readonly string[]): Promise<BufferedRun> {
  return runWithBuffers(['state', 'show', ...args], createRunEffects(tree.dir));
}

// endregion | Helpers
