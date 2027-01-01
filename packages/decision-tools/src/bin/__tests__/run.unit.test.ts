import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { describe, expect, it, onTestFinished } from 'vitest';

import { CATALOGUE } from '../../catalogue/catalogue.ts';
import type { StatusEffects } from '../../runner/read-server-status.ts';
import type { ServerState } from '../../runner/server-state.ts';
import type { StartEffects } from '../../runner/start-server.ts';
import { run, type RunEffects } from '../run.ts';
import { captureStreams } from '../test-utils/capture-streams.ts';

const running: ServerState = {
  supervisorPid: 50,
  serverPgid: 100,
  model: 'openjev-mlx-4bit',
  port: 8765,
  endpoint: 'http://127.0.0.1:8765/v1/systemone',
  startedAt: '2027-01-01T00:00:00.000Z',
  state: 'running',
};

describe(run, () => {
  it('prints the help, with the exit codes and the config path, for an empty argv', async () => {
    const streams = captureStreams();

    const code = await run([], buildEffects({}), streams);

    expect(code).toBe(0);
    expect(streams.out()).toMatch(/start/);
    expect(streams.out()).toMatch(/127 {2}uv/);
    expect(streams.out()).toMatch(/decision-tools\/config\.yaml/);
  });

  describe('start', () => {
    it('refuses to run off macOS on Apple Silicon', async () => {
      const streams = captureStreams();

      const code = await run(['start'], buildEffects({ platform: 'linux' }), streams);

      expect(code).toBe(1);
      expect(streams.err()).toMatch(/start needs macOS on Apple Silicon/);
    });

    it('reports a --config path that does not exist as a usage error', async () => {
      const streams = captureStreams();

      const code = await run(['start', '--config', 'missing.yaml'], buildEffects({}), streams);

      expect(code).toBe(2);
      expect(streams.err()).toMatch(/--config \S*missing\.yaml: file not found/);
    });

    it('reports an invalid config', async () => {
      const dir = makeTempDir();
      writeFileSync(path.join(dir, 'bad.yaml'), 'threshold: 0.05\n');
      const streams = captureStreams();

      const code = await run(['start', '-c', 'bad.yaml'], buildEffects({ cwd: dir }), streams);

      expect(code).toBe(1);
      expect(streams.err()).toMatch(/unknown key "threshold"/);
    });

    it('reports the endpoint once the server answers', async () => {
      const streams = captureStreams();

      const code = await run(['start'], buildEffects({ probeReady: true }), streams);

      expect(code).toBe(0);
      expect(streams.out()).toBe('thor-decide start: openjev-mlx-4bit answers at http://127.0.0.1:8765/v1/systemone\n');
    });

    it('reports a running server and changes nothing', async () => {
      const streams = captureStreams();

      const code = await run(['start'], buildEffects({ state: running, alive: true }), streams);

      expect(code).toBe(0);
      expect(streams.out()).toMatch(/already running at http:\/\/127\.0\.0\.1:8765\/v1\/systemone; nothing changed/);
    });

    it('exits 127 when uv is not on PATH', async () => {
      const streams = captureStreams();

      const code = await run(['start'], buildEffects({ missingUv: true }), streams);

      expect(code).toBe(127);
      expect(streams.err()).toMatch(/uv is not on PATH/);
    });
  });

  describe('status', () => {
    it('reports a running server as text and as JSON', async () => {
      const effects = buildEffects({ state: running, alive: true, footprint: 17.25 * 2 ** 30 });
      const text = captureStreams();
      const json = captureStreams();

      await expect(run(['status'], effects, text)).resolves.toBe(0);
      await expect(run(['status', '--json'], effects, json)).resolves.toBe(0);

      expect(text.out()).toBe(
        'thor-decide status: openjev-mlx-4bit is running at http://127.0.0.1:8765/v1/systemone, footprint 17.3 GiB\n',
      );
      expect(JSON.parse(json.out())).toStrictEqual({
        running: true,
        model: 'openjev-mlx-4bit',
        port: 8765,
        endpoint: running.endpoint,
        footprintBytes: 17.25 * 2 ** 30,
        lastStop: null,
      });
    });

    it('reports why the server last stopped, and exits 0', async () => {
      const stop = { reason: 'memory-ceiling', footprintBytes: 30 * 2 ** 30, at: '2027-01-01T01:00:00.000Z' } as const;
      const streams = captureStreams();

      const code = await run(['status'], buildEffects({ state: { ...running, state: 'stopped', stop } }), streams);

      expect(code).toBe(0);
      expect(streams.out()).toBe(
        'thor-decide status: not running; the watchdog stopped it at 2027-01-01T01:00:00.000Z, when its footprint reached 30.0 GiB\n',
      );
    });

    it('reports a machine that never ran a server', async () => {
      const streams = captureStreams();

      await run(['status'], buildEffects({}), streams);

      expect(streams.out()).toBe('thor-decide status: not running\n');
    });
  });

  describe('stop', () => {
    it('reports that nothing is running, and exits 0', async () => {
      const streams = captureStreams();

      await expect(run(['stop'], buildEffects({}), streams)).resolves.toBe(0);
      expect(streams.out()).toBe('thor-decide stop: no server is running; nothing changed\n');
    });
  });
});

// region | Helpers

/** Builds run effects over fake runner effects whose state, liveness, and readiness the options set. */
function buildEffects(options: {
  alive?: boolean;
  cwd?: string;
  footprint?: number;
  missingUv?: boolean;
  platform?: string;
  probeReady?: boolean;
  state?: ServerState;
}): RunEffects {
  let state = options.state;
  const runner: StartEffects & StatusEffects = {
    readState: () => state,
    writeState: (next) => {
      state = next;
    },
    isAlive: () => options.alive ?? false,
    bootTime: () => new Date(Date.UTC(2026, 11, 31)),
    signal: () => {},
    now: () => new Date(Date.UTC(2027, 0, 1)),
    sleep: () => Promise.resolve(),
    download: () =>
      Promise.resolve(
        options.missingUv === true
          ? { ok: false, kind: 'missing-uv' }
          : { ok: true, modelDir: '/hf/model', helperDir: '/hf/helper' },
      ),
    spawnSupervisor: () => 50,
    probe: () => Promise.resolve(options.probeReady ?? false),
    workerPath: '/pkg/worker/serve.py',
    sampleFootprint: () => Promise.resolve(options.footprint),
  };
  return {
    arch: 'arm64',
    catalogue: CATALOGUE,
    cwd: options.cwd ?? makeTempDir(),
    env: { XDG_CONFIG_HOME: makeTempDir(), XDG_STATE_HOME: makeTempDir() },
    homeDir: '/nonexistent-home',
    platform: options.platform ?? 'darwin',
    buildRunnerEffects: () => runner,
    resolveVersion: () => '0.0.0',
  };
}

/** Creates a temporary directory that is removed when the test finishes. */
function makeTempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'thor-decide-run-'));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// endregion | Helpers
