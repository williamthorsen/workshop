import type { CatalogueEntry } from '../catalogue/catalogue.ts';
import type { RunnerConfig } from '../config/read-config.ts';
import { buildServerCommand } from './build-server-command.ts';
import type { DownloadOutcome } from './download-entry.ts';
import { isSupervisorRunning, type ServerState } from './server-state.ts';
import type { StatePaths } from './state-paths.ts';
import { type StopEffects, stopServer } from './stop-server.ts';
import type { SupervisorSpec } from './supervise.ts';

/** How long `start` waits for the server to answer once the supervisor is spawned; the download comes before it. */
export const READINESS_TIMEOUT_MS = 300_000;

/** How often `start` asks the server whether it is ready. */
export const READINESS_POLL_MS = 1000;

/**
 * Starts the configured model's server, unless one is already running: downloads the entry, spawns the detached
 * supervisor, and waits until the server answers `/v1/version`. A server that does not answer in time is stopped.
 */
export async function startServer(input: StartInput, effects: StartEffects): Promise<StartOutcome> {
  const { config, entry, paths } = input;
  const existing = effects.readState();
  if (existing !== undefined && isSupervisorRunning(existing, effects)) {
    return { kind: 'already-running', state: existing };
  }

  const download = await effects.download(entry);
  if (!download.ok)
    return download.kind === 'missing-uv' ? { kind: 'missing-uv' } : { kind: 'failed', message: download.message };

  const baseUrl = `http://127.0.0.1:${config.port}`;
  const spec: SupervisorSpec = {
    server: buildServerCommand({
      config,
      entry,
      helperDir: download.helperDir,
      modelDir: download.modelDir,
      workerPath: effects.workerPath,
    }),
    stateFile: paths.stateFile,
    logFile: paths.logFile,
    model: entry.id,
    port: config.port,
    endpoint: `${baseUrl}/v1/systemone`,
    memoryCeilingBytes: config.memoryCeilingGib * 2 ** 30,
  };
  const supervisorPid = effects.spawnSupervisor(spec);

  const deadline = effects.now().getTime() + READINESS_TIMEOUT_MS;
  while (effects.now().getTime() < deadline) {
    if (await effects.probe(`${baseUrl}/v1/version`)) return { kind: 'started', endpoint: spec.endpoint };
    if (!effects.isAlive(supervisorPid)) {
      return { kind: 'failed', message: `the server stopped before it answered; see ${paths.logFile}` };
    }
    await effects.sleep(READINESS_POLL_MS);
  }

  await stopServer(effects);
  return {
    kind: 'failed',
    message: `the server did not answer within ${READINESS_TIMEOUT_MS / 1000} s and was stopped; see ${paths.logFile}`,
  };
}

/** What `start` starts, and where it records it. */
export interface StartInput {
  readonly config: RunnerConfig;
  readonly entry: CatalogueEntry;
  readonly paths: StatePaths;
}

/** The effects of `start`, which include those of `stop` for a server that never answers. */
export interface StartEffects extends StopEffects {
  readonly download: (entry: CatalogueEntry) => Promise<DownloadOutcome>;
  /** Spawns the detached supervisor with the spec and returns its PID. */
  readonly spawnSupervisor: (spec: SupervisorSpec) => number;
  /** Resolves to true when a GET of the URL answers 200. */
  readonly probe: (url: string) => Promise<boolean>;
  readonly workerPath: string;
}

/** How `start` ended. */
export type StartOutcome =
  | { readonly kind: 'started'; readonly endpoint: string }
  | { readonly kind: 'already-running'; readonly state: ServerState }
  | { readonly kind: 'missing-uv' }
  | { readonly kind: 'failed'; readonly message: string };
