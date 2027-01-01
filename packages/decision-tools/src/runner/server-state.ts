import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { isRecord } from '@williamthorsen/toolbelt.objects';

/** What the state file records about the server that the supervisor runs or last ran. */
export interface ServerState {
  readonly supervisorPid: number;
  /** The server's process group, which is also its leader's PID; null until the supervisor spawns it. */
  readonly serverPgid: number | null;
  readonly model: string;
  readonly port: number;
  readonly endpoint: string;
  readonly startedAt: string;
  readonly state: 'running' | 'stopped';
  readonly stop?: StopRecord;
}

/** Why the server stopped: the watchdog stopped it above the memory ceiling, it exited on its own, or `stop` stopped it. */
export type StopRecord =
  | { readonly reason: 'memory-ceiling'; readonly footprintBytes: number; readonly at: string }
  | { readonly reason: 'exited'; readonly exitCode: number | null; readonly at: string }
  | { readonly reason: 'stopped'; readonly at: string };

/** The process and clock effects with which a record's supervisor is checked. */
export interface SupervisorProbe {
  readonly isAlive: (pid: number) => boolean;
  /** Returns when the machine last booted. */
  readonly bootTime: () => Date;
}

/**
 * Returns true when the record is running and its supervisor still is. A record written before the last boot names
 * a PID that another process may now hold, so it is not running whether or not that PID is alive.
 */
export function isSupervisorRunning(state: ServerState, probe: SupervisorProbe): boolean {
  return (
    state.state === 'running' &&
    Date.parse(state.startedAt) > probe.bootTime().getTime() &&
    probe.isAlive(state.supervisorPid)
  );
}

/** Reads the state file, returning `undefined` when it is missing or does not hold a state. */
export function readServerState(stateFile: string): ServerState | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(stateFile, 'utf8'));
  } catch {
    return undefined;
  }
  return isServerState(parsed) ? parsed : undefined;
}

/** Writes the state file, creating its directory. */
export function writeServerState(stateFile: string, state: ServerState): void {
  mkdirSync(path.dirname(stateFile), { recursive: true });
  writeFileSync(stateFile, `${JSON.stringify(state, undefined, 2)}\n`);
}

// region | Helpers

/** Returns true when `value` has the fields of a state that the runner wrote. */
function isServerState(value: unknown): value is ServerState {
  return (
    isRecord(value) &&
    typeof value['supervisorPid'] === 'number' &&
    (value['serverPgid'] === null || typeof value['serverPgid'] === 'number') &&
    typeof value['model'] === 'string' &&
    typeof value['port'] === 'number' &&
    typeof value['endpoint'] === 'string' &&
    typeof value['startedAt'] === 'string' &&
    (value['state'] === 'running' || value['state'] === 'stopped') &&
    (value['stop'] === undefined || isStopRecord(value['stop']))
  );
}

/** Returns true when `value` is one of the stop records. */
function isStopRecord(value: unknown): value is StopRecord {
  if (!isRecord(value) || typeof value['at'] !== 'string') return false;
  switch (value['reason']) {
    case 'memory-ceiling':
      return typeof value['footprintBytes'] === 'number';
    case 'exited':
      return value['exitCode'] === null || typeof value['exitCode'] === 'number';
    case 'stopped':
      return true;
    default:
      return false;
  }
}

// endregion | Helpers
