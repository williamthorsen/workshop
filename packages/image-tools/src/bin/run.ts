import { createCli, runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import type { CatalogueResult } from '../catalogue/read-catalogue.ts';
import type { RunWorker } from '../worker/run-worker.ts';
import { defineGenerateCommand } from './generate-command.ts';
import { defineKeepCommand } from './keep-command.ts';
import { definePruneCommand } from './prune-command.ts';
import { defineReviewCommand } from './review-command.ts';
import { defineSpritesCommand } from './sprites-command.ts';

const { defineGroup } = createCli<RunEffects>();

/**
 * Runs the `thor-image` command line, writing to the given writers and resolving to the exit code rather than
 * exiting, so that the whole surface is exercisable without a process. An empty argv prints the help. A usage error
 * is reported through the writers with exit 2; any other error propagates to the caller.
 */
export async function run(args: readonly string[], effects: RunEffects, streams: RunStreams): Promise<number> {
  const catalogue = effects.readCatalogue();
  if (!catalogue.ok) {
    streams.stderr.write(
      `thor-image: the style catalogue is invalid:\n${catalogue.problems.map((problem) => `  ${problem}\n`).join('')}`,
    );
    return 1;
  }

  const root = defineGroup({
    summary:
      'Generate images in named styles from open-weight models, review a run on a contact sheet, keep a chosen image with the spec that reproduces it, prune the images that were not kept, and render coded pixel art to sprite strips.',
    epilog: `Exit codes:
  0    The images were rendered, reviewed, kept, or pruned, or help or version was printed
  1    Rendering failed, the sprite data was invalid or unreadable, the run record was missing or invalid,
       keep refused an image or an existing file, prune skipped a run that it could not read,
       or thor-image hit an internal error
  2    Usage error
  127  uv, which runs the renderer of generate, is not on PATH`,
    commands: {
      generate: defineGenerateCommand(catalogue.styles),
      keep: defineKeepCommand(),
      prune: definePruneCommand(),
      review: defineReviewCommand(),
      sprites: defineSpritesCommand(),
    },
  });
  return runCli(args.length === 0 ? ['--help'] : args, root, {
    name: 'thor-image',
    baseDir: effects.cwd,
    context: effects,
    version: () => effects.resolveVersion(),
    stdout: streams.stdout,
    stderr: streams.stderr,
  });
}

/** The effects deferred to the entry point, which keeps the runner free of process I/O. */
export interface RunEffects {
  readonly arch: string;
  /** The working directory, against which relative paths resolve. */
  readonly cwd: string;
  /** Returns a random seed for a run that names none. */
  readonly drawSeed: () => number;
  readonly env: Readonly<Record<string, string | undefined>>;
  /** The user's home directory, whose `.cache` holds runs when `XDG_CACHE_HOME` does not name a cache. */
  readonly homeDir: string;
  readonly now: () => Date;
  readonly platform: string;
  readonly readCatalogue: () => CatalogueResult;
  /** Returns the name of the working directory's project, which names its folder of runs under the cache. */
  readonly readProjectName: () => string;
  readonly resolveVersion: () => string;
  readonly runWorker: RunWorker;
}

/** The writers that receive the command's output. */
export interface RunStreams {
  readonly stderr: Writer;
  readonly stdout: Writer;
}
