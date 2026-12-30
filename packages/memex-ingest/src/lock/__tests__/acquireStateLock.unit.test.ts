import fs from 'node:fs';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import {
  acquireStateLock,
  isProcessRunning,
  LOCK_PATH,
  type LockEffects,
  StateLockHeldError,
} from '../acquireStateLock.ts';

describe(acquireStateLock, () => {
  it('creates the lock with its holder and removes it on release', async () => {
    using tree = createTempTree({ 'store.yaml': '' });

    const lock = await acquireStateLock(tree.dir, buildEffects({ pid: 10 }));

    expect(JSON.parse(readLock(tree.dir))).toStrictEqual({
      pid: 10,
      host: 'here',
      'started-at': '2026-12-02T10:00:00.000Z',
    });
    expect(lock.reclaimed).toBeUndefined();
    await lock.release();
    expect(tree.list('ingest')).toStrictEqual([]);
  });

  it('refuses a lock that a running process holds', async () => {
    using tree = createTempTree({ 'store.yaml': '' });
    await acquireStateLock(tree.dir, buildEffects({ pid: 10 }));

    await expect(acquireStateLock(tree.dir, buildEffects({ pid: 11 }))).rejects.toThrow(
      new StateLockHeldError(path.join(tree.dir, LOCK_PATH), {
        pid: 10,
        host: 'here',
        startedAt: '2026-12-02T10:00:00.000Z',
      }),
    );
  });

  it('reclaims the lock of a process on this host that is not running', async () => {
    using tree = createTempTree({ 'store.yaml': '' });
    await acquireStateLock(tree.dir, buildEffects({ pid: 10 }));

    const lock = await acquireStateLock(tree.dir, buildEffects({ pid: 11, isProcessRunning: () => false }));

    expect(lock.reclaimed).toMatchObject({ pid: 10, host: 'here' });
    expect(JSON.parse(readLock(tree.dir))).toMatchObject({ pid: 11 });
    expect(tree.list('ingest')).toStrictEqual(['state.lock']);
  });

  it('refuses to reclaim a stale lock that another run is already replacing', async () => {
    using tree = createTempTree({ 'store.yaml': '' });
    await acquireStateLock(tree.dir, buildEffects({ pid: 10 }));
    fs.writeFileSync(path.join(tree.dir, `${LOCK_PATH}.reclaim`), '{"pid":12}\n');

    await expect(acquireStateLock(tree.dir, buildEffects({ pid: 11, isProcessRunning: () => false }))).rejects.toThrow(
      `another run is replacing it; remove ${path.join(tree.dir, LOCK_PATH)}.reclaim`,
    );
    expect(JSON.parse(readLock(tree.dir))).toMatchObject({ pid: 10 });
  });

  it('leaves the lock of a run that replaced the stale lock after this run read it', async () => {
    using tree = createTempTree({ 'store.yaml': '' });
    await acquireStateLock(tree.dir, buildEffects({ pid: 10 }));
    const lockFile = path.join(tree.dir, LOCK_PATH);
    const replaced = `${JSON.stringify({ pid: 12, host: 'here', 'started-at': '2026-12-02T10:00:01.000Z' })}\n`;
    // The liveness check runs between this run's read of the stale lock and its replacement of it.
    const isProcessRunning = () => {
      fs.writeFileSync(lockFile, replaced);
      return false;
    };

    await expect(acquireStateLock(tree.dir, buildEffects({ pid: 11, isProcessRunning }))).rejects.toThrow(
      'is held by pid 12',
    );
    expect(readLock(tree.dir)).toBe(replaced);
    expect(tree.list('ingest')).toStrictEqual(['state.lock']);
  });

  it('never reclaims the lock of another host', async () => {
    using tree = createTempTree({ 'store.yaml': '' });
    await acquireStateLock(tree.dir, buildEffects({ pid: 10, host: 'there' }));

    await expect(acquireStateLock(tree.dir, buildEffects({ isProcessRunning: () => false }))).rejects.toThrow(
      StateLockHeldError,
    );
  });

  it('refuses a lock file that does not name its holder', async () => {
    using tree = createTempTree({ [LOCK_PATH]: 'garbage' });

    await expect(acquireStateLock(tree.dir, buildEffects({ isProcessRunning: () => false }))).rejects.toThrow(
      'does not name its holder',
    );
  });

  it('leaves a lock that another run created after this one was released', async () => {
    using tree = createTempTree({ 'store.yaml': '' });
    const lock = await acquireStateLock(tree.dir, buildEffects({ pid: 10 }));
    await acquireStateLock(tree.dir, buildEffects({ pid: 11, isProcessRunning: () => false }));

    await lock.release();

    expect(JSON.parse(readLock(tree.dir))).toMatchObject({ pid: 11 });
  });
});

describe(isProcessRunning, () => {
  it('reports this process as running', () => {
    expect(isProcessRunning(process.pid)).toBe(true);
  });
});

// region | Helpers

/** Returns lock effects for a holder on host `here` whose process is running, which the overrides replace. */
function buildEffects(overrides: Partial<LockEffects> = {}): LockEffects {
  return {
    pid: 1,
    host: 'here',
    now: () => new Date('2026-12-02T10:00:00Z'),
    isProcessRunning: () => true,
    ...overrides,
  };
}

/** Reads the lock file of the store at `dir`. */
function readLock(dir: string): string {
  return fs.readFileSync(path.join(dir, LOCK_PATH), 'utf8');
}

// endregion | Helpers
