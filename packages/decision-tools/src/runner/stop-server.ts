import { isSupervisorRunning, type ServerState, type SupervisorProbe } from './server-state.ts';
import { STOP_GRACE_MS } from './supervise.ts';

/** How long `stop` waits for the supervisor to stop the server and exit before it kills both. */
export const SUPERVISOR_GRACE_MS = STOP_GRACE_MS + 5000;

/**
 * Stops the running server through its supervisor, and kills the supervisor and the server's group when the
 * supervisor does not exit within its grace period. Reports `not-running` when no server runs, including when the
 * state file names a supervisor that is no longer alive or was recorded before the last boot.
 */
export async function stopServer(effects: StopEffects): Promise<{ kind: 'stopped' } | { kind: 'not-running' }> {
  const state = effects.readState();
  if (state === undefined || !isSupervisorRunning(state, effects)) return { kind: 'not-running' };

  effects.signal(state.supervisorPid, 'SIGTERM');
  const deadline = effects.now().getTime() + SUPERVISOR_GRACE_MS;
  while (effects.isAlive(state.supervisorPid) && effects.now().getTime() < deadline) {
    await effects.sleep(250);
  }

  if (effects.isAlive(state.supervisorPid)) {
    effects.signal(state.supervisorPid, 'SIGKILL');
    if (state.serverPgid !== null) effects.signal(-state.serverPgid, 'SIGKILL');
  }
  if (effects.readState()?.state !== 'stopped') {
    effects.writeState({ ...state, state: 'stopped', stop: { reason: 'stopped', at: effects.now().toISOString() } });
  }
  return { kind: 'stopped' };
}

/** The process, clock, and file effects of `stop`. */
export interface StopEffects extends SupervisorProbe {
  readonly readState: () => ServerState | undefined;
  readonly writeState: (state: ServerState) => void;
  /** Sends a signal to a PID, or to a process group when the PID is negative, ignoring a process that is gone. */
  readonly signal: (pid: number, signal: 'SIGTERM' | 'SIGKILL') => void;
  readonly now: () => Date;
  readonly sleep: (ms: number) => Promise<void>;
}
