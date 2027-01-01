import { describe, expect, it } from 'vitest';

import { CATALOGUE } from '../../catalogue/catalogue.ts';
import { DEFAULT_CONFIG } from '../../config/read-config.ts';
import { readServerStatus } from '../read-server-status.ts';
import type { ServerState } from '../server-state.ts';
import { READINESS_TIMEOUT_MS, type StartEffects, startServer } from '../start-server.ts';
import { stopServer } from '../stop-server.ts';
import { createFakeClock } from '../test-utils/create-fake-clock.ts';

const entry = CATALOGUE['openjev-mlx-4bit'];
if (entry === undefined) throw new Error('The catalogue lacks openjev-mlx-4bit.');
const paths = { stateFile: '/state/server.json', logFile: '/state/server.log' };
const input = { config: DEFAULT_CONFIG, entry, paths };

const running: ServerState = {
  supervisorPid: 50,
  serverPgid: 100,
  model: 'openjev-mlx-4bit',
  port: 8765,
  endpoint: 'http://127.0.0.1:8765/v1/systemone',
  startedAt: '2027-01-01T00:00:00.000Z',
  state: 'running',
};
const afterStart = '2027-01-01T06:00:00.000Z';

describe(startServer, () => {
  it('downloads, spawns the supervisor with the bounds, and returns once the server answers', async () => {
    const world = createWorld({ readyAfterProbes: 3 });

    const outcome = await startServer(input, world.effects);

    expect(outcome).toStrictEqual({ kind: 'started', endpoint: 'http://127.0.0.1:8765/v1/systemone' });
    expect(world.spawned).toHaveLength(1);
    expect(world.spawned[0]).toMatchObject({
      stateFile: paths.stateFile,
      model: 'openjev-mlx-4bit',
      memoryCeilingBytes: 24 * 2 ** 30,
      server: { command: 'uv', args: expect.arrayContaining(['/pkg/worker/serve.py', '/hf/model']) },
    });
    expect(world.probes).toStrictEqual(Array.from({ length: 3 }, () => 'http://127.0.0.1:8765/v1/version'));
  });

  it('does not start a second server', async () => {
    const world = createWorld({ state: running, alive: [50] });

    const outcome = await startServer(input, world.effects);

    expect(outcome).toStrictEqual({ kind: 'already-running', state: running });
    expect(world.spawned).toHaveLength(0);
  });

  it('starts over a stale state file whose supervisor is gone', async () => {
    const world = createWorld({ state: running, readyAfterProbes: 1 });

    expect((await startServer(input, world.effects)).kind).toBe('started');
  });

  it('starts over a record from before the last boot whose PID another process holds', async () => {
    const world = createWorld({ state: running, alive: [50], bootedAt: afterStart, readyAfterProbes: 1 });

    expect((await startServer(input, world.effects)).kind).toBe('started');
  });

  it('fails with the log path when the supervisor dies before the server answers', async () => {
    const world = createWorld({ supervisorDiesAfterProbes: 2 });

    const outcome = await startServer(input, world.effects);

    expect(outcome).toStrictEqual({
      kind: 'failed',
      message: 'the server stopped before it answered; see /state/server.log',
    });
  });

  it('stops a server that does not answer within the readiness timeout', async () => {
    const world = createWorld({});

    const outcome = await startServer(input, world.effects);

    expect(outcome).toMatchObject({ kind: 'failed', message: expect.stringContaining('did not answer within 300 s') });
    expect(world.probes).toHaveLength(READINESS_TIMEOUT_MS / 1000);
    expect(world.signals).toContainEqual([50, 'SIGTERM']);
  });

  it('passes a download failure through without spawning anything', async () => {
    const world = createWorld({});
    const effects: StartEffects = {
      ...world.effects,
      download: () => Promise.resolve({ ok: false, kind: 'failed', message: 'digest mismatch' }),
    };

    await expect(startServer(input, effects)).resolves.toStrictEqual({ kind: 'failed', message: 'digest mismatch' });
    expect(world.spawned).toHaveLength(0);
  });
});

describe(stopServer, () => {
  it('reports not-running without a state file, or with a dead supervisor', async () => {
    await expect(stopServer(createWorld({}).effects)).resolves.toStrictEqual({ kind: 'not-running' });
    await expect(stopServer(createWorld({ state: running }).effects)).resolves.toStrictEqual({ kind: 'not-running' });
  });

  it('does not signal a PID from a record written before the last boot', async () => {
    const world = createWorld({ state: running, alive: [50], bootedAt: afterStart });

    await expect(stopServer(world.effects)).resolves.toStrictEqual({ kind: 'not-running' });
    expect(world.signals).toStrictEqual([]);
  });

  it('asks the supervisor to stop and leaves its record in place', async () => {
    const world = createWorld({ state: running, alive: [50], supervisorExitsOnSigterm: true });

    await expect(stopServer(world.effects)).resolves.toStrictEqual({ kind: 'stopped' });
    expect(world.signals).toStrictEqual([[50, 'SIGTERM']]);
    expect(world.state()?.stop).toMatchObject({ reason: 'stopped' });
  });

  it('kills the supervisor and the server group when the supervisor does not exit', async () => {
    const world = createWorld({ state: running, alive: [50] });

    await stopServer(world.effects);

    expect(world.signals).toStrictEqual([
      [50, 'SIGTERM'],
      [50, 'SIGKILL'],
      [-100, 'SIGKILL'],
    ]);
    expect(world.state()).toMatchObject({ state: 'stopped', stop: { reason: 'stopped' } });
  });
});

describe(readServerStatus, () => {
  it('reports nothing without a state file', async () => {
    await expect(readServerStatus(createWorld({}).effects)).resolves.toStrictEqual({
      running: false,
      model: null,
      port: null,
      endpoint: null,
      footprintBytes: null,
      lastStop: null,
    });
  });

  it('reports a running server with its footprint', async () => {
    const world = createWorld({ state: running, alive: [50], footprint: 17 * 2 ** 30 });

    await expect(readServerStatus(world.effects)).resolves.toStrictEqual({
      running: true,
      model: 'openjev-mlx-4bit',
      port: 8765,
      endpoint: running.endpoint,
      footprintBytes: 17 * 2 ** 30,
      lastStop: null,
    });
  });

  it('reports the last stop of a stopped server', async () => {
    const stop = { reason: 'memory-ceiling', footprintBytes: 30 * 2 ** 30, at: '2027-01-01T01:00:00.000Z' } as const;
    const world = createWorld({ state: { ...running, state: 'stopped', stop } });

    await expect(readServerStatus(world.effects)).resolves.toMatchObject({
      running: false,
      footprintBytes: null,
      lastStop: stop,
    });
  });

  it('reports a running record whose supervisor is gone, or predates the last boot, as lost without a time', async () => {
    const gone = createWorld({ state: running });
    const rebooted = createWorld({ state: running, alive: [50], bootedAt: afterStart });

    expect((await readServerStatus(gone.effects)).lastStop).toStrictEqual({ reason: 'lost' });
    expect((await readServerStatus(rebooted.effects)).lastStop).toStrictEqual({ reason: 'lost' });
  });
});

// region | Helpers

/** Creates start, stop, and status effects over an in-memory state file and a table of live PIDs. */
function createWorld(options: {
  state?: ServerState;
  alive?: readonly number[];
  bootedAt?: string;
  readyAfterProbes?: number;
  supervisorDiesAfterProbes?: number;
  supervisorExitsOnSigterm?: boolean;
  footprint?: number;
}) {
  const clock = createFakeClock();
  let state = options.state;
  const alive = new Set(options.alive);
  const spawned: unknown[] = [];
  const probes: string[] = [];
  const signals: Array<[number, string]> = [];

  const effects: StartEffects & Parameters<typeof readServerStatus>[0] = {
    readState: () => state,
    writeState: (next) => {
      state = next;
    },
    isAlive: (pid) => alive.has(pid),
    bootTime: () => new Date(options.bootedAt ?? '2026-12-31T00:00:00.000Z'),
    signal: (pid, signal) => {
      signals.push([pid, signal]);
      if (!(pid === 50 && (signal === 'SIGKILL' || options.supervisorExitsOnSigterm))) {
        return;
      }

      alive.delete(50);
      if (state !== undefined && signal === 'SIGTERM') {
        state = { ...state, state: 'stopped', stop: { reason: 'stopped', at: clock.now().toISOString() } };
      }
    },
    now: clock.now,
    sleep: clock.sleep,
    download: () => Promise.resolve({ ok: true, modelDir: '/hf/model', helperDir: '/hf/helper' }),
    spawnSupervisor: (spec) => {
      spawned.push(spec);
      alive.add(50);
      state = { ...running, state: 'running' };
      return 50;
    },
    probe: (url) => {
      probes.push(url);
      if (probes.length === options.supervisorDiesAfterProbes) alive.delete(50);
      return Promise.resolve(probes.length === options.readyAfterProbes);
    },
    workerPath: '/pkg/worker/serve.py',
    sampleFootprint: () => Promise.resolve(options.footprint),
  };
  return { effects, spawned, probes, signals, state: () => state };
}

// endregion | Helpers
