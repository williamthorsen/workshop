import { createCli, runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { recordGroup } from './recordGroup.ts';
import { storeGroup } from './storeGroup.ts';
import { taskGroup } from './taskGroup.ts';

const { defineGroup } = createCli<RunEffects>();

const ROOT = defineGroup({
  summary: 'Create, check, read, write, and repair stores of linked records.',
  epilog: `Exit codes:
  0  No finding is an error, or help or version was printed
  1  A finding is an error, a record was not written, a record that a command names is not in the store, a store
     cannot be read, or memex hit an internal error
  2  Usage error, such as a directory that does not contain store.yaml, or one that already contains it for
     memex store init`,
  deprecatedNames: {
    check: ['store', 'check'],
    find: ['record', 'find'],
    fix: ['store', 'fix'],
    get: ['record', 'view'],
    init: ['store', 'init'],
    list: ['record', 'list'],
    new: ['record', 'create'],
    referrers: ['record', 'referrers'],
  },
  commands: {
    record: recordGroup,
    store: storeGroup,
    task: taskGroup,
  },
});

/**
 * Runs the `memex` command line, writing to the given writers and resolving to the exit code rather than exiting, so
 * that the whole surface is exercisable without a process. An empty argv prints the help. A usage error is reported
 * through the writers with exit 2; any other error propagates to the caller.
 */
export async function run(args: readonly string[], effects: RunEffects, streams: RunStreams): Promise<number> {
  return runCli(args.length === 0 ? ['--help'] : args, ROOT, {
    name: 'memex',
    context: effects,
    version: () => effects.resolveVersion(),
    stdout: streams.stdout,
    stderr: streams.stderr,
  });
}

/** The effects deferred to the entry point, which keeps the runner free of process I/O. */
export interface RunEffects {
  readonly cwd: () => string;
  /** Returns the current moment, against which `memex task list` decides which tasks are overdue. */
  readonly now: () => Date;
  /** Reads stdin to its end; called only for `memex record create --from -`. */
  readonly readStdin: () => Promise<string>;
  readonly resolveVersion: () => string;
}

/** The writers that receive the command's output. */
export interface RunStreams {
  readonly stderr: Writer;
  readonly stdout: Writer;
}
