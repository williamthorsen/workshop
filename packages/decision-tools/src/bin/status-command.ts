import { type Command, createCli } from '@williamthorsen/toolbelt.cli/candidate';

import { readServerStatus, type ServerStatus } from '../runner/read-server-status.ts';
import type { StopRecord } from '../runner/server-state.ts';
import { resolveStateDir, resolveStatePaths } from '../runner/state-paths.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/** Defines the `status` command. */
export function defineStatusCommand(): Command<RunEffects> {
  return defineCommand({
    summary: 'Report whether the server is running',
    description:
      "Report whether the server is running, with its model, its endpoint, and its physical footprint, or why it last stopped. Status exits 0 whether or not a server runs. The footprint comes from macOS's footprint command and is null elsewhere.",
    flags: {
      json: {
        type: 'boolean',
        description:
          'Print the status as JSON: running, model, port, endpoint, footprintBytes, and lastStop, each null when it does not apply',
      },
    },
    examples: [
      { description: 'Report the status', command: '{invocation}' },
      { description: 'Read the endpoint from a script', command: '{invocation} --json' },
    ],
    run: async ({ context, flags, stdout }) => {
      const paths = resolveStatePaths(resolveStateDir(context.env, context.homeDir));
      const status = await readServerStatus(context.buildRunnerEffects(paths));
      stdout.write(flags.json ? `${JSON.stringify(status, undefined, 2)}\n` : renderStatus(status));
      return 0;
    },
  });
}

/** Renders the status as text for a person. */
export function renderStatus(status: ServerStatus): string {
  if (status.running) {
    const footprint = status.footprintBytes === null ? 'unknown' : formatGib(status.footprintBytes);
    return `thor-decide status: ${status.model} is running at ${status.endpoint}, footprint ${footprint}\n`;
  }
  if (status.lastStop === null) return 'thor-decide status: not running\n';
  return `thor-decide status: not running; ${describeStop(status.lastStop)}\n`;
}

// region | Helpers

/** Describes why the server last stopped. */
function describeStop(stop: StopRecord): string {
  switch (stop.reason) {
    case 'memory-ceiling':
      return `the watchdog stopped it at ${stop.at}, when its footprint reached ${formatGib(stop.footprintBytes)}`;
    case 'exited':
      return `it exited with ${stop.exitCode === null ? 'a signal' : `code ${stop.exitCode}`} at ${stop.at}`;
    case 'stopped':
      return `it was stopped at ${stop.at}`;
    case 'lost':
      return 'its supervisor ended without recording why';
  }
}

/** Formats a byte count in GiB with one decimal. */
function formatGib(bytes: number): string {
  return `${(bytes / 2 ** 30).toFixed(1)} GiB`;
}

// endregion | Helpers
