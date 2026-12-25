import process from 'node:process';

import { runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { GIT_ADAPTERS } from '../commands/git-adapters.ts';
import { REPO_COMMANDS } from '../commands/repo-commands.ts';
import { PROG, type RepoContext } from '../commands/verb-run.ts';
import { createGhOwnerLister, createGhReader } from '../github/github-repo.ts';
import { createGhPortableSource } from '../portable-index/github-source.ts';
import { createGhIndexFetcher } from '../portable-index/index-fetcher.ts';

/**
 * Runs the thor-repo CLI for the given argv and resolves to the process exit code. An empty argv prints the help.
 *
 * Never calls `process.exit`: The bin entrypoint owns that, keeping this function testable.
 */
export async function run(argv: readonly string[], options: RunOptions = buildProcessOptions()): Promise<number> {
  return runCli(argv.length === 0 ? ['--help'] : argv, REPO_COMMANDS, { name: PROG, ...options });
}

/** The context and writers with which `run` invokes the command tree. */
export interface RunOptions {
  context: RepoContext;
  stderr: Writer;
  stdout: Writer;
}

// region | Helpers

/** Builds the options that bind the CLI to the current process, to the clock, to git, and to gh. */
function buildProcessOptions(): RunOptions {
  return {
    context: {
      adapters: GIT_ADAPTERS,
      cwd: process.cwd(),
      env: process.env,
      github: createGhReader(process.env),
      indexFetcher: createGhIndexFetcher(process.env),
      isStdoutTty: () => process.stdout.isTTY,
      listOwnerRepos: createGhOwnerLister(process.env),
      now: () => new Date(),
      portableSource: createGhPortableSource(process.env),
    },
    stderr: process.stderr,
    stdout: process.stdout,
  };
}

// endregion | Helpers
