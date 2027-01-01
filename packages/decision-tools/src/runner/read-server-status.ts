import { isSupervisorRunning, type ServerState, type StopRecord, type SupervisorProbe } from './server-state.ts';

/** Reports whether the server runs, what it serves, its footprint, and why it last stopped. */
export async function readServerStatus(effects: StatusEffects): Promise<ServerStatus> {
  const state = effects.readState();
  if (state === undefined) {
    return { running: false, model: null, port: null, endpoint: null, footprintBytes: null, lastStop: null };
  }

  const base = { model: state.model, port: state.port, endpoint: state.endpoint };
  if (!isSupervisorRunning(state, effects)) {
    return { running: false, ...base, footprintBytes: null, lastStop: state.stop ?? { reason: 'lost' } };
  }

  const footprintBytes = state.serverPgid === null ? undefined : await effects.sampleFootprint(state.serverPgid);
  return { running: true, ...base, footprintBytes: footprintBytes ?? null, lastStop: null };
}

/** The effects of reading the status. */
export interface StatusEffects extends SupervisorProbe {
  readonly readState: () => ServerState | undefined;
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
  readonly lastStop: LastStop | null;
}

/** Why the server last stopped, or `lost` when a record's supervisor ended without recording a reason. */
export type LastStop = StopRecord | { readonly reason: 'lost' };
