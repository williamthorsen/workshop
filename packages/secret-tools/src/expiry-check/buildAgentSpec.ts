import path from 'node:path';

import type { AgentSpec } from '@williamthorsen/launchd-agent';

/** The launchd label of the expiry check's agent, which also names its plist. */
export const AGENT_LABEL = 'dev.thorsen.thor-secret.expiry-check';

/** The local time of day at which the agent runs the check. */
export const AGENT_SCHEDULE = { hour: 9, minute: 0 } as const;

/**
 * The program that the agent runs: the package manager's launcher for `thor-secret`, which keeps its path across
 * upgrades, or the bin script that this process runs, which Node runs directly.
 */
export interface AgentProgram {
  readonly kind: 'shim' | 'script';
  readonly path: string;
}

/** What the agent's spec is built from. */
export interface AgentSpecInput {
  /** The config file that `install` was given, which the agent passes on to `run`. */
  readonly configPath: string | undefined;
  readonly homeDir: string;
  /** Homebrew's bin directory, which `launchd-agent`'s default `PATH` contains and the spec's `PATH` replaces. */
  readonly homebrewBin: string | undefined;
  /** The Node binary that runs `install`. */
  readonly nodePath: string;
  readonly program: AgentProgram;
}

/**
 * Builds the spec of the agent that runs `expiry-check run` daily. Its `PATH` leads with the directory of the Node
 * that ran `install`, because a launcher finds `node` on `PATH` and launchd's default `PATH` does not contain it.
 */
export function buildAgentSpec({ configPath, homeDir, homebrewBin, nodePath, program }: AgentSpecInput): AgentSpec {
  const command = program.kind === 'shim' ? [program.path] : [nodePath, program.path];
  const configArguments = configPath === undefined ? [] : ['--config', path.resolve(configPath)];
  const pathEntries = [path.dirname(nodePath), ...(homebrewBin === undefined ? [] : [homebrewBin]), SYSTEM_PATH];

  return {
    environment: { PATH: pathEntries.join(':') },
    label: AGENT_LABEL,
    logDir: findLogDir(homeDir),
    programArguments: [...command, 'expiry-check', 'run', ...configArguments],
    trigger: { startCalendarInterval: AGENT_SCHEDULE },
  };
}

/** Locates the directory that receives the agent's `stdout.log` and `stderr.log`. */
export function findLogDir(homeDir: string): string {
  return path.join(homeDir, 'Library/Logs/thor-secret');
}

// region | Helpers

/** The system directories of launchd's default `PATH`. */
const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

// endregion | Helpers
