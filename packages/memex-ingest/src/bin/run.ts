import { createCli, runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import type { Judge } from '../model/types.ts';
import type { IngestEffects } from '../run/runIngest.ts';
import { runCommand } from './runCommand.ts';
import { stateGroup } from './stateGroup.ts';

const { defineGroup } = createCli<RunEffects>();

const ROOT = defineGroup({
  summary: 'Turn new items from external sources into records of a memex store.',
  epilog: `Exit codes:
  0  Every source was read, or help or version was printed
  1  A source could not be read, the state's lock is held, a feed file cannot be read, the ingest config, the
     state, or a feed is invalid, the store is not in a git work tree, ingest/state.json has uncommitted
     changes, a commit failed, or the model's API refused a judge call, such as for a missing credential
  2  Usage error, such as a directory without store.yaml above it or a feed path that does not exist`,
  commands: {
    run: runCommand,
    state: stateGroup,
  },
});

/**
 * Runs the `memex-ingest` command line, writing to the given writers and resolving to the exit code rather than
 * exiting, so that the whole surface is exercisable without a process. An empty argv prints the help. A usage error
 * is reported through the writers with exit 2; any other error propagates to the caller.
 */
export async function run(args: readonly string[], effects: RunEffects, streams: RunStreams): Promise<number> {
  return runCli(args.length === 0 ? ['--help'] : args, ROOT, {
    name: 'memex-ingest',
    context: effects,
    version: () => effects.resolveVersion(),
    stdout: streams.stdout,
    stderr: streams.stderr,
  });
}

/** The effects deferred to the entry point, which keeps the runner free of process I/O. */
export interface RunEffects extends IngestEffects {
  readonly cwd: () => string;
  /** Creates the judge that decides what each group of new items means, for the model that the config names. */
  readonly createJudge: (model: string) => Judge;
  /** Reads a text file; called only for `memex-ingest run --feed <path>`. */
  readonly readFile: (file: string) => Promise<string>;
  /** Reads stdin to its end; called only for `memex-ingest run --feed -`. */
  readonly readStdin: () => Promise<string>;
  readonly resolveVersion: () => string;
}

/** The writers that receive the command's output. */
export interface RunStreams {
  readonly stderr: Writer;
  readonly stdout: Writer;
}
