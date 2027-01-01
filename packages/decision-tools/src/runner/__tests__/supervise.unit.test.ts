import { describe, expect, it } from 'vitest';

import type { ServerState } from '../server-state.ts';
import { type SpawnedServer, superviseServer, type SupervisorEffects, type SupervisorSpec } from '../supervise.ts';
import { createFakeClock } from '../test-utils/create-fake-clock.ts';

const spec: SupervisorSpec = {
  server: { command: 'uv', args: ['run'], env: {} },
  stateFile: '/state/server.json',
  logFile: '/state/server.log',
  model: 'openjev-mlx-4bit',
  port: 8765,
  endpoint: 'http://127.0.0.1:8765/v1/systemone',
  memoryCeilingBytes: 24 * 2 ** 30,
};

describe(superviseServer, () => {
  it('records the running server, then its exit code when it exits on its own', async () => {
    const harness = createHarness({ exitAfterSamples: 2, footprints: [] });

    const record = await superviseServer(spec, harness.effects);

    expect(record).toMatchObject({ reason: 'exited', exitCode: 3 });
    expect(harness.states[0]).toMatchObject({ supervisorPid: 50, serverPgid: 100, state: 'running', port: 8765 });
    expect(harness.states.at(-1)).toMatchObject({ state: 'stopped', stop: { reason: 'exited', exitCode: 3 } });
  });

  it('stops the group above the memory ceiling and records the footprint', async () => {
    const over = 30 * 2 ** 30;
    const harness = createHarness({ footprints: [17 * 2 ** 30, over] });

    const record = await superviseServer(spec, harness.effects);

    expect(record).toMatchObject({ reason: 'memory-ceiling', footprintBytes: over });
    expect(harness.signals).toStrictEqual(['SIGTERM']);
    expect(harness.logs).toStrictEqual([
      `watchdog: footprint ${over} bytes exceeds the ceiling of ${spec.memoryCeilingBytes}`,
    ]);
  });

  it('sends SIGKILL when the server ignores SIGTERM for the grace period', async () => {
    const harness = createHarness({ footprints: [30 * 2 ** 30], ignoreSigterm: true });

    const record = await superviseServer(spec, harness.effects);

    expect(record.reason).toBe('memory-ceiling');
    expect(harness.signals).toStrictEqual(['SIGTERM', 'SIGKILL']);
  });

  it('stops the server and records why when the supervisor is asked to terminate', async () => {
    const harness = createHarness({ footprints: [], terminateAfterSamples: 1 });

    const record = await superviseServer(spec, harness.effects);

    expect(record.reason).toBe('stopped');
    expect(harness.signals).toStrictEqual(['SIGTERM']);
  });

  it('logs a failed sample and keeps watching', async () => {
    const harness = createHarness({ footprints: [undefined, 1000], exitAfterSamples: 2 });

    const record = await superviseServer(spec, harness.effects);

    expect(record.reason).toBe('exited');
    expect(harness.logs).toStrictEqual(['watchdog: the footprint sample failed']);
  });
});

// region | Helpers

/**
 * Creates supervisor effects around a fake server. Each watchdog interval takes the next footprint; the server exits
 * with 3 after `exitAfterSamples` intervals, and on a signal unless it ignores SIGTERM.
 */
function createHarness(options: {
  footprints: ReadonlyArray<number | undefined>;
  exitAfterSamples?: number;
  ignoreSigterm?: boolean;
  terminateAfterSamples?: number;
}) {
  const clock = createFakeClock();
  const states: ServerState[] = [];
  const signals: string[] = [];
  const logs: string[] = [];
  const exit = Promise.withResolvers<number | null>();
  let samples = 0;
  let terminate: () => void = () => {};

  const server: SpawnedServer = {
    pid: 100,
    exited: exit.promise,
    signal: (signal) => {
      signals.push(signal);
      if (signal === 'SIGKILL' || !options.ignoreSigterm) exit.resolve(null);
    },
  };

  const effects: SupervisorEffects = {
    pid: 50,
    now: clock.now,
    sleep: async (ms) => {
      await clock.sleep(ms);
      // Yield so that a signal's exit settles before the interval does
      await new Promise((resolve) => setImmediate(resolve));
    },
    spawnServer: () => server,
    sampleFootprint: () => {
      samples += 1;
      if (samples === options.exitAfterSamples) exit.resolve(3);
      if (samples === options.terminateAfterSamples) terminate();
      return Promise.resolve(options.footprints[samples - 1]);
    },
    writeState: (state) => {
      states.push(state);
    },
    onTerminate: (callback) => {
      terminate = callback;
    },
    log: (line) => {
      logs.push(line);
    },
  };
  return { effects, states, signals, logs };
}

// endregion | Helpers
