import { type Command, createCli } from '@williamthorsen/toolbelt.cli/candidate';

import { resolveStateDir, resolveStatePaths } from '../runner/state-paths.ts';
import { stopServer, SUPERVISOR_GRACE_MS } from '../runner/stop-server.ts';
import type { RunEffects } from './run.ts';

const { defineCommand } = createCli<RunEffects>();

/** Defines the `stop` command. */
export function defineStopCommand(): Command<RunEffects> {
  return defineCommand({
    summary: 'Stop the running server',
    description: `Ask the supervisor to stop the server with SIGTERM, and kill both when they have not exited after ${SUPERVISOR_GRACE_MS / 1000} seconds. Stop succeeds when no server is running.`,
    examples: [{ description: 'Stop the server', command: '{invocation}' }],
    run: async ({ context, stdout }) => {
      const paths = resolveStatePaths(resolveStateDir(context.env, context.homeDir));
      const outcome = await stopServer(context.buildRunnerEffects(paths));
      stdout.write(
        outcome.kind === 'stopped'
          ? 'thor-decide stop: stopped the server\n'
          : 'thor-decide stop: no server is running; nothing changed\n',
      );
      return 0;
    },
  });
}
