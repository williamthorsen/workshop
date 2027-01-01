import { createCli, runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import type { CatalogueEntry } from '../catalogue/catalogue.ts';
import type { StatusEffects } from '../runner/read-server-status.ts';
import type { StartEffects } from '../runner/start-server.ts';
import type { StatePaths } from '../runner/state-paths.ts';
import { defineCalibrateCommand } from './calibrate-command.ts';
import { defineStartCommand } from './start-command.ts';
import { defineStatusCommand } from './status-command.ts';
import { defineStopCommand } from './stop-command.ts';

const { defineGroup } = createCli<RunEffects>();

/**
 * Runs the `thor-decide` command line, writing to the given writers and resolving to the exit code rather than
 * exiting, so that the whole surface is exercisable without a process. An empty argv prints the help.
 */
export function run(args: readonly string[], effects: RunEffects, streams: RunStreams): Promise<number> {
  const root = defineGroup({
    summary:
      'Start, stop, and report the local decision-model server, which runs on loopback with its memory bounded, and derive a threshold from labelled examples. Its config file is $XDG_CONFIG_HOME/decision-tools/config.yaml, or ~/.config/decision-tools/config.yaml; the design doc (https://github.com/williamthorsen/workshop/blob/main/packages/decision-tools/docs/design.md#config) lists its keys.',
    epilog: `Exit codes:
  0    The command succeeded, or help or version was printed
  1    The server did not start, the config is invalid, calibrate could not score an example, or thor-decide hit
       an internal error
  2    Usage error
  127  uv, which downloads the model and runs the server, is not on PATH`,
    commands: {
      calibrate: defineCalibrateCommand(),
      start: defineStartCommand(),
      status: defineStatusCommand(),
      stop: defineStopCommand(),
    },
  });
  return runCli(args.length === 0 ? ['--help'] : args, root, {
    name: 'thor-decide',
    baseDir: effects.cwd,
    context: effects,
    version: () => effects.resolveVersion(),
    stdout: streams.stdout,
    stderr: streams.stderr,
  });
}

/** The effects deferred to the entry point, which keeps the commands free of process I/O. */
export interface RunEffects {
  readonly arch: string;
  /** The entries that `start` may serve, by id. */
  readonly catalogue: Readonly<Record<string, CatalogueEntry>>;
  /** The working directory, against which a relative `--config` resolves. */
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homeDir: string;
  readonly platform: string;
  /** Returns the process, clock, and file effects of the runner, recording state under `paths`. */
  readonly buildRunnerEffects: (paths: StatePaths) => StartEffects & StatusEffects;
  readonly resolveVersion: () => string;
}

/** The writers that receive the command's output. */
export interface RunStreams {
  readonly stderr: Writer;
  readonly stdout: Writer;
}
