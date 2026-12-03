import type { TakeDisposition } from '../archive/plan-take.ts';
import type { VoiceConfig } from '../config/read-machine-config.ts';

/**
 * A validated `revoice` for the entry point to perform: the aidemo stage that voices the narration through the proxy,
 * the stages that follow it, and the take.
 */
export interface RevoiceRequest {
  /** The aidemo bin, which the entry point runs with the node that runs `thor-demo`. */
  readonly bin: string;
  readonly cwd: string;
  /** The demo's directory, whose voice manifest the performer adjusts after the `voice` stage. */
  readonly demoDir: string;
  /** aidemo's environment, to which the performer adds the proxy's base URL. */
  readonly env: NodeJS.ProcessEnv;
  /** The silence, in milliseconds, that the proxy appends to each scene's clip. */
  readonly extraGapMs: number;
  /** The arguments of each aidemo stage that runs once the server has stopped, in order. */
  readonly laterStages: readonly (readonly string[])[];
  readonly take: TakeDisposition;
  readonly voice: VoiceConfig;
  /** The arguments of the aidemo stage that voices the narration, the only stage that the server serves. */
  readonly voiceStage: readonly string[];
}
