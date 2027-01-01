import type { CatalogueEntry } from '../catalogue/catalogue.ts';
import type { RunnerConfig } from '../config/read-config.ts';

/** Returns the `uv` invocation and the environment that run the entry's server under the configured bounds. */
export function buildServerCommand(input: ServerCommandInput): ServerCommand {
  const { config, entry, helperDir, modelDir, workerPath } = input;
  return {
    command: 'uv',
    args: [
      'run',
      '--no-project',
      '--python',
      entry.pythonVersion,
      ...entry.packages.flatMap((requirement) => ['--with', requirement]),
      'python',
      workerPath,
      '--cache-limit-gib',
      String(config.cacheLimitGib),
      '--memory-limit-gib',
      String(config.memoryCeilingGib),
      '--max-state-chars',
      String(config.maxStateChars),
      `${helperDir}/${entry.helper.shimMlx.path}`,
      '--helper',
      `${helperDir}/${entry.helper.shim.path}`,
      '--model',
      modelDir,
      '--port',
      String(config.port),
    ],
    env: Object.fromEntries(
      Object.entries(entry.env).map(([key, value]) => [key, value.split('{model}').join(modelDir)]),
    ),
  };
}

/** What the server command is built from. */
export interface ServerCommandInput {
  readonly config: RunnerConfig;
  readonly entry: CatalogueEntry;
  /** The snapshot directory of the helper repository. */
  readonly helperDir: string;
  /** The snapshot directory of the model repository. */
  readonly modelDir: string;
  readonly workerPath: string;
}

/** A command to spawn, with the variables to add to the inherited environment. */
export interface ServerCommand {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}
