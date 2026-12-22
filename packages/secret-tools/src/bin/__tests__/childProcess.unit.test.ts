import { EventEmitter } from 'node:events';
import process from 'node:process';

import { describe, expect, it, vi } from 'vitest';

import { runChild } from '../childProcess.ts';

const { spawnMock } = vi.hoisted(() => ({ spawnMock: vi.fn() }));

vi.mock('node:child_process', () => ({ spawn: spawnMock }));

type FakeChild = EventEmitter & { listenersAtSpawn: Record<string, number> | undefined };

const SIGNALS: readonly NodeJS.Signals[] = ['SIGHUP', 'SIGINT', 'SIGTERM'];

describe(runChild, () => {
  it('installs its signal handlers before it spawns the command, and removes them when the command exits', async () => {
    const baseline = countListeners();
    const child = mockSpawn();

    const outcome = runChild('cmd', [], {});
    child.emit('exit', 0, null);

    await expect(outcome).resolves.toStrictEqual({ exitCode: 0 });
    expect(child.listenersAtSpawn).toStrictEqual(offsetCounts(baseline, 1));
    expect(countListeners()).toStrictEqual(baseline);
  });

  it('removes its signal handlers when the command cannot be started', async () => {
    const baseline = countListeners();
    const child = mockSpawn();

    const outcome = runChild('cmd', [], {});
    child.emit('error', Object.assign(new Error('spawn cmd ENOENT'), { code: 'ENOENT' }));

    await expect(outcome).resolves.toStrictEqual({ spawnError: 'not-found' });
    expect(countListeners()).toStrictEqual(baseline);
  });

  it('removes its signal handlers when spawn throws', async () => {
    const baseline = countListeners();
    spawnMock.mockImplementationOnce(() => {
      throw new TypeError('invalid argument');
    });

    await expect(runChild('cmd', [], {})).rejects.toThrow('invalid argument');
    expect(countListeners()).toStrictEqual(baseline);
  });
});

// region | Helpers

/** Counts the listeners on each signal that `runChild` handles. */
function countListeners(): Record<string, number> {
  return Object.fromEntries(SIGNALS.map((signal) => [signal, process.listenerCount(signal)]));
}

/** Makes the next `spawn` call return a fake child that records the signal listeners present when it was spawned. */
function mockSpawn(): FakeChild {
  // eslint-disable-next-line unicorn/prefer-event-target -- it stands in for a ChildProcess, which is an EventEmitter.
  const child: FakeChild = Object.assign(new EventEmitter(), { listenersAtSpawn: undefined });
  spawnMock.mockImplementationOnce(() => {
    child.listenersAtSpawn = countListeners();
    return child;
  });
  return child;
}

/** Adds an offset to every count. */
function offsetCounts(counts: Record<string, number>, offset: number): Record<string, number> {
  return Object.fromEntries(Object.entries(counts).map(([signal, count]) => [signal, count + offset]));
}

// endregion | Helpers
