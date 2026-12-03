import path from 'node:path';

import type { ReadoutData } from '@williamthorsen/readout';
import { createCli, type FlagDefinition, runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { renderAsdfShimsText, resolveAsdfShimsExitCode, runAsdfShims } from './runAsdfShims.ts';
import { renderPnpmText, resolvePnpmExitCode, runPnpm } from './runPnpm.ts';
import { LOCKFILES, parseActiveDays, runRmModules } from './runRmModules.ts';
import type { ThorNodeEffects } from './thor-node-effects.ts';
import { PNPM, type RenderedText, serializeResult } from './thor-node-result.ts';

const JSON_FLAG = {
  type: 'boolean',
  description: 'Print the result as one JSON document on stdout',
} satisfies FlagDefinition;

const { defineCommand, defineGroup } = createCli<ThorNodeEffects>();

const EXIT_CODES = `Exit codes:
  0  A check found nothing to fix, or rm-modules completed
  1  A check found something to fix, rm-modules failed to delete an entry, or thor-node hit an internal error
  2  Usage or validation error
  3  The command does not apply; the reason is on stderr`;

const ASDF_SHIMS_DESCRIPTION = `Report every asdf shim that names the nodejs plugin but not the active version. Such a shim stays on PATH and
fails when invoked. Each is classified as an orphan, which shadows another executable of that name on PATH, or
as having no other provider, and the commands that provide or remove it are printed. A shim that an installed
version of another asdf plugin also provides is not reported, since asdf may resolve the command there.`;

const ASDF_SHIMS_EPILOG = `The active version is the one running this command, read from its install path, so the check spawns nothing
and needs no repository. It exits 1 when a shim is stranded, 0 when none is, and 3 when node is not an asdf
install.

The printed remedies use \`asdf reshim nodejs\`, which regenerates every shim from the installed versions,
rather than \`asdf reshim nodejs <version>\`, which merges into an existing shim and keeps stale lines.

--json prints one document with outcome (clean, stranded, or not-applicable), reason, install (plugin, version,
dataDir), and shims, each with name, otherProvider, backingPackage, providingVersions, provideCommands, and
removeCommands. A field that does not apply is null, and the exit codes do not change.`;

const PNPM_DESCRIPTION = `Check the pnpm that runs in the working directory against the packageManager pin of the nearest package.json
declaring one, from the working directory upward, and name what provides the pnpm on PATH: the asdf pnpm plugin,
corepack or an npm-global pnpm under a nodejs version, an asdf shim stranded under the running node, or otherwise
its path.`;

const PNPM_EPILOG = `The version that runs is read by running \`pnpm --version\` in the pinned directory, the one process that this
command spawns: pnpm 10 and later switch themselves to the pinned version whatever provides them, and corepack
selects it, so a version read from the filesystem would report the installed pnpm and a mismatch that does not
exist. That run may download the pinned version on first use.

It prints repair commands only when the versions differ, and they install the pin through whatever provides
pnpm now.

It exits 1 when the versions differ, when pnpm reported no version, or when pnpm is not on PATH; 0 when they
match; and 3, with the reason on stderr, when no pin is in reach or the pin names another package manager.

--json prints one document with outcome (match, mismatch, no-version, absent, or not-applicable), provider (its kind
and path, with the fields of that kind), pin (manifestPath, dir, version), version, failure, reason, and repairs. A
field that does not apply is null, and the exit codes do not change.`;

const PATH_OPERAND = {
  name: 'path',
  description: 'The directory to search; the working directory when omitted',
  optional: true,
} as const;

const RM_MODULES_DESCRIPTION = `Delete every node_modules directory under a path, without asking. The search follows no symlinks and does not
search inside a node_modules directory, and nothing outside the matched node_modules trees is touched, apart from
the lockfiles that --with-lockfile names. --dry-run reports what would be deleted and deletes nothing.`;

const RM_MODULES_EPILOG = `A node_modules that contains files tracked by git is always kept, so a committed fixture survives. One that git
cannot inspect, or whose project cannot be read, is kept, with a warning on stderr.

--with-lockfile also deletes ${LOCKFILES.join(', ')} from the path itself, and from none of its
subdirectories.

--protect-list names a file that keeps each node_modules whose parent directory a pattern matches or lies beneath.
No protect-list applies without it, and a missing file is an error. One glob per line (*, **, ?), absolute or
starting with ~, with # comments:

  ~/repos/atlassian/mcp-*
  ~/repos/*/*.live

--active-days keeps a node_modules when the git index of its enclosing work tree, or outside a work tree its
parent directory, was modified within that many days. A linked worktree is judged by its own index. No active guard
applies without it.

Sizes are allocated disk space, as du reports it. A pnpm project shares files with the pnpm store, so deleting its
node_modules frees less until \`pnpm store prune\` runs.

It exits 0 when it completes; 1 when a deletion fails; and 3, with the reason on stderr, when the path is not an
existing directory.

--json prints one document with outcome (planned, applied, or not-applicable), reason, path, protectList,
activeDays, warnings (path, message), directories, each with path, status (candidate, deleted, failed, tracked,
protected, active, or unreadable), bytes, pattern, lastActivityAt, and message, and lockfiles, each with path,
status (candidate, deleted, or failed), and message. A field that does not apply is null, and the exit codes do
not change.`;

const ROOT = defineGroup({
  summary:
    'Utilities for inspecting the Node.js runtime and the commands that it installs, and for deleting node_modules directories.',
  epilog: EXIT_CODES,
  commands: {
    'asdf-shims': defineCommand({
      summary: 'Report asdf node shims that the active nodejs version does not provide',
      description: ASDF_SHIMS_DESCRIPTION,
      epilog: ASDF_SHIMS_EPILOG,
      flags: { json: JSON_FLAG },
      run: ({ context, flags, stderr, stdout }) => {
        const result = runAsdfShims(context);
        const text = renderAsdfShimsText(result);

        return writeResult(
          { exitCode: resolveAsdfShimsExitCode(result), json: flags.json, result, text },
          stdout,
          stderr,
        );
      },
    }),
    [PNPM]: defineCommand({
      summary: 'Check the pnpm that runs here against the nearest packageManager pin',
      description: PNPM_DESCRIPTION,
      epilog: PNPM_EPILOG,
      flags: { json: JSON_FLAG },
      run: ({ context, flags, stderr, stdout }) => {
        const result = runPnpm(context);
        const text = renderPnpmText(result, context.execPath);

        return writeResult({ exitCode: resolvePnpmExitCode(result), json: flags.json, result, text }, stdout, stderr);
      },
    }),
    'rm-modules': defineCommand({
      summary: 'Delete every node_modules directory under a path',
      description: RM_MODULES_DESCRIPTION,
      epilog: RM_MODULES_EPILOG,
      operands: [PATH_OPERAND],
      flags: {
        activeDays: {
          type: 'string',
          description: 'Keep a directory whose project was active within this many days',
          valueHint: 'n',
          parse: parseActiveDays,
        },
        dryRun: { type: 'boolean', description: 'Report what would be deleted, and delete nothing' },
        json: JSON_FLAG,
        protectList: { type: 'path', description: 'Keep the directories that this file matches', valueHint: 'file' },
        withLockfile: { type: 'boolean', description: "Also delete the path's own lockfiles" },
      },
      run: ({ context, flags, operands, stderr, stdout }) =>
        runRmModules({ ...flags, path: path.resolve(context.cwd, operands.path ?? '.') }, context, { stderr, stdout }),
    }),
  },
});

/**
 * Runs the `thor-node` command line, writing to the given writers and resolving to the exit code rather than exiting,
 * so that the whole surface is exercisable without a process. A usage error is reported through the writers with exit
 * 2; any other error propagates to the caller.
 *
 * @internal
 */
export async function run(args: string[], effects: ThorNodeEffects, streams: ThorNodeStreams): Promise<number> {
  return runCli(args, ROOT, {
    name: 'thor-node',
    baseDir: effects.cwd,
    context: effects,
    version: () => effects.resolveVersion(),
    stdout: streams.stdout,
    stderr: streams.stderr,
  });
}

/** The writers that receive the command's output. */
export interface ThorNodeStreams {
  readonly stderr: Writer;
  readonly stdout: Writer;
}

// region | Helpers

/** A check's result, with its rendering, its exit code, and whether to write it as JSON. */
interface ResultOutput {
  readonly exitCode: number;
  readonly json: boolean;
  readonly result: ReadoutData;
  readonly text: RenderedText;
}

/**
 * Writes a check's result to the streams, its text or under `json` its JSON document, and returns its exit code. The
 * text's stderr is written either way, since it contains only reasons and warnings.
 */
function writeResult(output: ResultOutput, stdout: Writer, stderr: Writer): number {
  const stdoutText = output.json ? serializeResult(output.result) : output.text.stdout;
  if (stdoutText !== '') stdout.write(stdoutText);
  if (output.text.stderr !== '') stderr.write(output.text.stderr);

  return output.exitCode;
}

// endregion | Helpers
