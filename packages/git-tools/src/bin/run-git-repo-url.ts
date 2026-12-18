import { createCli, createTextBuffer, runCli, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { normalizeRemoteUrl } from '../portable/normalize-remote-url.ts';
import type { RemoteUrlResult, WorkTreeState } from './read-remote-url.ts';

const EXIT_FAILURE = 1;

const EXIT_GIT_MISSING = 127;

const { defineCommand } = createCli<GitRepoUrlEffects>();

const ROOT = defineCommand({
  summary: 'Print the browsable URL of a git remote.',
  description:
    'Print the https URL at which the repository of a remote can be browsed, reading the remote through `git remote get-url` so that `insteadOf` rewrites apply. Git runs this command as `git repo-url`.',
  epilog: `Exit codes:
  0    The URL was printed
  1    The directory is not inside a git work tree, the remote does not exist, or its URL is not a network URL
  2    Usage or validation error
  127  git is not on PATH`,
  flags: {
    remote: {
      type: 'string',
      description: 'The remote to read (default origin)',
      valueHint: 'name',
      parse: parseRemoteName,
    },
  },
  run: ({ context, flags, stderr, stdout }) => {
    const remote = flags.remote ?? 'origin';

    const workTree = context.checkWorkTree();
    if (workTree === 'git-missing') return reportGitMissing(stderr);
    if (workTree === 'outside') {
      stderr.write('git-repo-url: Not inside a git work tree.\n');
      return EXIT_FAILURE;
    }

    const result = context.readRemoteUrl(remote);
    if (!result.ok) {
      if (result.reason === 'git-missing') return reportGitMissing(stderr);
      stderr.write(`${result.message}\n`);
      return EXIT_FAILURE;
    }

    const browsableUrl = normalizeRemoteUrl(result.url);
    if (browsableUrl === undefined) {
      stderr.write(
        `git-repo-url: The URL of remote \`${remote}\` is not a network URL: ${result.url}\nPass --remote to choose another remote.\n`,
      );
      return EXIT_FAILURE;
    }

    stdout.write(`${browsableUrl}\n`);
    return;
  },
});

/**
 * Runs the `git-repo-url` command line, returning what to write and exit with rather than doing either, so that the
 * whole surface is exercisable without a process.
 */
export async function runGitRepoUrl(args: readonly string[], effects: GitRepoUrlEffects): Promise<RunResult> {
  const stdout = createTextBuffer();
  const stderr = createTextBuffer();
  const exitCode = await runCli(args, ROOT, {
    name: 'git-repo-url',
    context: effects,
    version: () => effects.resolveVersion(),
    stdout,
    stderr,
  });

  return { exitCode, stderr: stderr.text, stdout: stdout.text };
}

/** The effects deferred to the entry point, which keeps the runner free of I/O. */
export interface GitRepoUrlEffects {
  readonly checkWorkTree: () => WorkTreeState;
  readonly readRemoteUrl: (remote: string) => RemoteUrlResult;
  readonly resolveVersion: () => string;
}

/** What the caller should write to each stream and exit with. */
export interface RunResult {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

// region | Helpers

/** Rejects a blank remote name, which git would otherwise report as a missing remote with an empty name. */
function parseRemoteName(value: string): string {
  if (value.trim() === '') throw new Error('The remote name is blank.');

  return value;
}

/** Reports that git could not be run, returning the exit code that names a missing command. */
function reportGitMissing(stderr: Writer): number {
  stderr.write('git-repo-url: git is not on PATH.\n');
  return EXIT_GIT_MISSING;
}

// endregion | Helpers
