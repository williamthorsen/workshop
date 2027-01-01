import type { ServerState, StopRecord } from './server-state.ts';

/** Reports whether the server runs, what it serves, its footprint, and why it last stopped. */
export async function readServerStatus(effects: StatusEffects): Promise<ServerStatus> {
  const state = effects.readState();
  if (state === undefined) {
    return { running: false, model: null, port: null, endpoint: null, footprintBytes: null, lastStop: null };
  }

  const alive = state.state === 'running' && effects.isAlive(state.supervisorPid);
  const base = { model: state.model, port: state.port, endpoint: state.endpoint };
  if (!alive) {
    const lastStop: StopRecord = state.stop ?? { reason: 'lost', at: effects.now().toISOString() };
    return { running: false, ...base, footprintBytes: null, lastStop };
  }

  const footprintBytes = state.serverPgid === null ? undefined : await effects.sampleFootprint(state.serverPgid);
  return { running: true, ...base, footprintBytes: footprintBytes ?? null, lastStop: null };
}

/** The effects of reading the status. */
export interface StatusEffects {
  readonly readState: () => ServerState | undefined;
  readonly isAlive: (pid: number) => boolean;
  readonly now: () => Date;
  /** Resolves to the group's footprint in bytes, or `undefined` when it cannot be sampled, as off macOS. */
  readonly sampleFootprint: (pgid: number) => Promise<number | undefined>;
}

/** The status that `thor-decide status` prints; a field that does not apply is null. */
export interface ServerStatus {
  readonly running: boolean;
  readonly model: string | null;
  readonly port: number | null;
  readonly endpoint: string | null;
  readonly footprintBytes: number | null;
  readonly lastStop: StopRecord | null;
}
