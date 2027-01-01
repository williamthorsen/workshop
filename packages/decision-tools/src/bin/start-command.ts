import { existsSync } from 'node:fs';
import path from 'node:path';

import { CliError, type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { readConfig, resolveConfigPath } from '../config/read-config.ts';
import { startServer } from '../runner/start-server.ts';
import { resolveStateDir, resolveStatePaths } from '../runner/state-paths.ts';
import type { RunEffects } from './run.ts';

/** The exit code for a required external command that is not on `PATH`. */
export const EXIT_MISSING_COMMAND = 127;

const { defineCommand } = createCli<RunEffects>();

/** Defines the `start` command. */
export function defineStartCommand(): Command<RunEffects> {
  return defineCommand({
    summary: "Start the configured model's server in the background",
    description:
      "Download the configured catalogue entry's weights and server code at their pinned revisions into the Hugging Face cache, start its server on 127.0.0.1 at the configured port under a supervisor that stops it above memory-ceiling-gib, and return once it answers. The first start downloads about 15 GB. Start does nothing when a server is already running. It needs macOS on Apple Silicon and uv. The server's output goes to $XDG_STATE_HOME/decision-tools/server.log, or ~/.local/state/decision-tools/server.log.",
    flags: {
      config: {
        type: 'path',
        short: 'c',
        description: 'Read the config from this file. Default: $XDG_CONFIG_HOME/decision-tools/config.yaml',
        valueHint: 'path',
      },
    },
    examples: [
      { description: 'Start the server with the default config', command: '{invocation}' },
      { description: 'Start it with another config', command: '{invocation} --config ./low-memory.yaml' },
    ],
    run: async ({ context, flags, stderr, stdout }) => {
      if (context.platform !== 'darwin' || context.arch !== 'arm64') {
        throw new CliError('start needs macOS on Apple Silicon, where MLX runs; run thor-decide start on such a Mac');
      }

      const configPath = resolveStartConfigPath(context, flags.config);
      const configResult = readConfig(configPath);
      if (!configResult.ok) throw new CliError(configResult.message);
      const { config } = configResult;
      const entry = context.catalogue[config.model];
      if (entry === undefined) throw new CliError(`${configPath}: model ${config.model} is not in the catalogue`);

      const paths = resolveStatePaths(resolveStateDir(context.env, context.homeDir));
      stderr.write(`thor-decide start: downloading ${entry.id} if it is not cached, then starting its server\n`);
      const outcome = await startServer({ config, entry, paths }, context.buildRunnerEffects(paths));
      switch (outcome.kind) {
        case 'started':
          stdout.write(`thor-decide start: ${entry.id} answers at ${outcome.endpoint}\n`);
          return 0;
        case 'already-running':
          stdout.write(
            `thor-decide start: ${outcome.state.model} is already running at ${outcome.state.endpoint}; nothing changed\n`,
          );
          return 0;
        case 'missing-uv':
          throw new CliError('uv is not on PATH; install it with brew install uv, then run thor-decide start again', {
            exitCode: EXIT_MISSING_COMMAND,
          });
        case 'failed':
          throw new CliError(outcome.message);
      }
    },
  });
}

// region | Helpers

/** Returns the config path that `--config` names, which must exist, or the default path, which may be absent. */
function resolveStartConfigPath(context: RunEffects, configFlag: string | undefined): string {
  if (configFlag === undefined) return resolveConfigPath(context.env, context.homeDir);
  const configPath = path.resolve(context.cwd, configFlag);
  if (!existsSync(configPath)) throw new UsageError(`--config ${configFlag}: file not found`);
  return configPath;
}

// endregion | Helpers
