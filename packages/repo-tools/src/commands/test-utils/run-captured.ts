import type { Writer } from '@williamthorsen/toolbelt.cli/candidate';

import { run } from '../../bin/run.ts';
import type { GitHubOwnerLister, GitHubReader } from '../../github/github-repo.ts';
import type { PortableSource } from '../../portable-index/github-source.ts';
import type { IndexFetcher } from '../../portable-index/index-fetcher.ts';
import { GIT_ADAPTERS } from '../repo-commands.ts';
import type { CloneAdapters } from '../verb-run.ts';

/** The outcome of a captured run: its exit status, and its stdout and stderr without their final newline. */
export interface CapturedRun {
  status: number;
  stderr: string;
  stdout: string;
}

/**
 * Runs the CLI in process with only the given environment, recording what it writes. Without a `github` reader, a
 * `listOwnerRepos` lister, a `portableSource`, or an `indexFetcher`, every GitHub read fails, so that no test reaches
 * the network.
 */
export async function runCaptured(
  argv: readonly string[],
  setup: {
    adapters?: CloneAdapters;
    cwd?: string;
    env?: Record<string, string>;
    github?: GitHubReader;
    indexFetcher?: IndexFetcher;
    listOwnerRepos?: GitHubOwnerLister;
    now?: () => Date;
    portableSource?: PortableSource;
  } = {},
): Promise<CapturedRun> {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const status = await run(argv, {
    context: {
      adapters: setup.adapters ?? GIT_ADAPTERS,
      cwd: setup.cwd ?? '/',
      env: setup.env ?? {},
      github: setup.github ?? (() => 'GitHub is not read in this test'),
      indexFetcher: setup.indexFetcher ?? (() => 'GitHub is not read in this test'),
      isStdoutTty: () => false,
      listOwnerRepos: setup.listOwnerRepos ?? (() => 'GitHub is not read in this test'),
      now: setup.now ?? (() => new Date('2026-12-07T00:00:00Z')),
      portableSource: setup.portableSource ?? UNREACHABLE_SOURCE,
    },
    stderr: buildRecorder(stderr),
    stdout: buildRecorder(stdout),
  });
  return { status, stderr: joinChunks(stderr), stdout: joinChunks(stdout) };
}

// region | Helpers

/** A source whose every read fails. */
const UNREACHABLE_SOURCE: PortableSource = {
  extractTree: () => 'GitHub is not read in this test',
  readHeads: (repos) => Object.fromEntries(repos.map((repo) => [repo, 'GitHub is not read in this test'])),
};

/** Builds a writer that appends each chunk that it is given to `chunks`. */
function buildRecorder(chunks: string[]): Writer {
  return {
    write: (chunk: string) => {
      chunks.push(chunk);
    },
  };
}

/** Joins recorded chunks, dropping the final newline. */
function joinChunks(chunks: readonly string[]): string {
  return chunks.join('').replace(/\n$/, '');
}

// endregion | Helpers
