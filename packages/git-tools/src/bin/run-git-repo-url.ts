import { createCli, createTextBuffer, runCli, UsageError, type Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { buildPageUrlBase, type RepositoryPage } from '../portable/build-page-url-base.ts';
import { encodeBranchPath } from '../portable/encode-branch-path.ts';
import { normalizeRemoteUrl } from '../portable/normalize-remote-url.ts';
import type { CommitResult, RemoteUrlResult, WorkTreeState } from './read-remote-url.ts';

const EXIT_FAILURE = 1;

const EXIT_GIT_MISSING = 127;

const { defineCommand } = createCli<GitRepoUrlEffects>();

const ROOT = defineCommand({
  summary: 'Print the browsable URL of a git remote.',
  description:
    'Print the https URL at which the repository of a remote can be browsed, reading the remote through `git remote get-url` so that `insteadOf` rewrites apply. With --commit or --branch, print the URL of a commit or a branch instead, for a remote on GitHub or Bitbucket. Git runs this command as `git repo-url`.',
  epilog: `Exit codes:
  0    The URL was printed
  1    The directory is not inside a git work tree, the remote does not exist, its URL is not a network URL,
       the remote's host does not support --commit or --branch, or the --commit reference does not resolve
       to a commit
  2    Usage or validation error
  127  git is not on PATH`,
  flags: {
    branch: {
      type: 'string',
      description: 'Print the URL of the named branch on the remote, which need not exist locally',
      valueHint: 'name',
      parse: parseBranchName,
    },
    commit: {
      type: 'string',
      description: 'Print the URL of the commit that a reference names, such as a branch, a tag, a SHA, or HEAD~2',
      valueHint: 'ref',
      parse: parseCommitRef,
    },
    remote: {
      type: 'string',
      description: 'The remote to read (default origin)',
      valueHint: 'name',
      parse: parseRemoteName,
    },
  },
  run: ({ context, flags, stderr, stdout }) => {
    if (flags.branch !== undefined && flags.commit !== undefined) {
      throw new UsageError('--branch and --commit name different pages; pass one of them.');
    }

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

    if (flags.branch !== undefined) {
      const branchUrlBase = buildSupportedPageUrlBase({ browsableUrl, page: 'branch', remote, stderr });
      if (branchUrlBase === undefined) return EXIT_FAILURE;

      stdout.write(`${branchUrlBase}${encodeBranchPath(flags.branch)}\n`);
      return;
    }

    if (flags.commit !== undefined) {
      return writeCommitUrl({ browsableUrl, context, ref: flags.commit, remote, stderr, stdout });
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
  readonly resolveCommit: (ref: string) => CommitResult;
  readonly resolveVersion: () => string;
}

/** What the caller should write to each stream and exit with. */
export interface RunResult {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

// region | Helpers

/**
 * Builds the base URL of a branch or a commit page on the remote, reporting a host that does not support it and
 * returning `undefined` then.
 */
function buildSupportedPageUrlBase({
  browsableUrl,
  page,
  remote,
  stderr,
}: {
  browsableUrl: string;
  page: RepositoryPage;
  remote: string;
  stderr: Writer;
}): string | undefined {
  const pageUrlBase = buildPageUrlBase(browsableUrl, page);
  if (pageUrlBase.ok) return pageUrlBase.base;

  stderr.write(
    `git-repo-url: --${page} supports GitHub and Bitbucket remotes; the host of remote \`${remote}\` is ${pageUrlBase.host}.\n`,
  );
  return undefined;
}

/** Rejects a blank branch name as a usage error, because it cannot name a branch. */
function parseBranchName(value: string): string {
  if (value.trim() === '') throw new Error('The branch name is blank.');

  return value;
}

/** Rejects a blank reference as a usage error, because it cannot name a commit. */
function parseCommitRef(value: string): string {
  if (value.trim() === '') throw new Error('The commit reference is blank.');

  return value;
}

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

/** Prints the URL of the commit that `ref` names, checking the remote's host before resolving the reference. */
function writeCommitUrl({
  browsableUrl,
  context,
  ref,
  remote,
  stderr,
  stdout,
}: {
  browsableUrl: string;
  context: GitRepoUrlEffects;
  ref: string;
  remote: string;
  stderr: Writer;
  stdout: Writer;
}): number | undefined {
  const commitUrlBase = buildSupportedPageUrlBase({ browsableUrl, page: 'commit', remote, stderr });
  if (commitUrlBase === undefined) return EXIT_FAILURE;

  const commit = context.resolveCommit(ref);
  if (!commit.ok) {
    if (commit.reason === 'git-missing') return reportGitMissing(stderr);
    stderr.write(`git-repo-url: \`${ref}\` does not resolve to a commit.\n`);
    return EXIT_FAILURE;
  }

  stdout.write(`${commitUrlBase}${commit.sha}\n`);
  return;
}

// endregion | Helpers
