import type { ServerCommand } from './build-server-command.ts';
import type { ServerState, StopRecord } from './server-state.ts';

/** How often the watchdog samples the server's footprint. */
export const WATCHDOG_INTERVAL_MS = 2000;

/** How long the server has to exit after SIGTERM before it receives SIGKILL. */
export const STOP_GRACE_MS = 10_000;

/**
 * Runs the server until it exits, sampling its footprint and stopping it above the memory ceiling, and stopping it
 * when the supervisor is asked to terminate. Records the running server, then why it stopped, in the state file.
 */
export async function superviseServer(spec: SupervisorSpec, effects: SupervisorEffects): Promise<StopRecord> {
  const server = effects.spawnServer(spec.server);
  const running: ServerState = {
    supervisorPid: effects.pid,
    serverPgid: server.pid,
    model: spec.model,
    port: spec.port,
    endpoint: spec.endpoint,
    startedAt: effects.now().toISOString(),
    state: 'running',
  };
  effects.writeState(running);

  let exited = false;
  const exit = (async () => {
    const exitCode = await server.exited;
    exited = true;
    return exitCode;
  })();

  /** Resolves once a watchdog interval passes without the server exiting. */
  async function waitInterval(): Promise<typeof NOT_EXITED> {
    await effects.sleep(WATCHDOG_INTERVAL_MS);
    return NOT_EXITED;
  }
  let stopping: StopRecord | undefined;

  /** Stops the server's group with SIGTERM, then SIGKILL once the grace period passes. */
  async function stopGroup(): Promise<void> {
    server.signal('SIGTERM');
    await Promise.race([exit, effects.sleep(STOP_GRACE_MS)]);
    if (!exited) server.signal('SIGKILL');
  }

  effects.onTerminate(() => {
    if (stopping !== undefined) return;
    stopping = { reason: 'stopped', at: effects.now().toISOString() };
    void stopGroup();
  });

  let record: StopRecord | undefined;
  while (record === undefined) {
    const exitCode = await Promise.race([exit, waitInterval()]);
    if (exitCode !== NOT_EXITED) {
      record = stopping ?? { reason: 'exited', exitCode, at: effects.now().toISOString() };
    } else if (stopping === undefined) {
      const footprintBytes = await effects.sampleFootprint(server.pid);
      if (footprintBytes === undefined) {
        effects.log('watchdog: the footprint sample failed');
      } else if (footprintBytes > spec.memoryCeilingBytes) {
        effects.log(`watchdog: footprint ${footprintBytes} bytes exceeds the ceiling of ${spec.memoryCeilingBytes}`);
        stopping = { reason: 'memory-ceiling', footprintBytes, at: effects.now().toISOString() };
        void stopGroup();
      }
    }
  }

  effects.writeState({ ...running, state: 'stopped', stop: record });
  return record;
}

/** What the supervisor runs, and what it records; passed to the detached supervisor process as JSON. */
export interface SupervisorSpec {
  readonly server: ServerCommand;
  readonly stateFile: string;
  readonly logFile: string;
  readonly model: string;
  readonly port: number;
  readonly endpoint: string;
  readonly memoryCeilingBytes: number;
}

/** The process, clock, and file effects of the supervisor. */
export interface SupervisorEffects {
  /** The supervisor's own PID. */
  readonly pid: number;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
  /** Spawns the server as the leader of its own process group. */
  readonly spawnServer: (command: ServerCommand) => SpawnedServer;
  readonly sampleFootprint: (pgid: number) => Promise<number | undefined>;
  readonly writeState: (state: ServerState) => void;
  /** Registers the callback that runs when the supervisor receives SIGTERM. */
  readonly onTerminate: (callback: () => void) => void;
  /** Appends a line to the server log. */
  readonly log: (line: string) => void;
}

/** A spawned server: its PID, which is also its process group, a signal to its group, and its exit code. */
export interface SpawnedServer {
  readonly pid: number;
  readonly signal: (signal: 'SIGTERM' | 'SIGKILL') => void;
  readonly exited: Promise<number | null>;
}

// region | Helpers

const NOT_EXITED: unique symbol = Symbol('not exited');

// endregion | Helpers
