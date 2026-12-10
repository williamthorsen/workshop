import fs from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';

import type { GitHubFacts, GitHubOwnerLister, GitHubReader, OwnerRepo } from '../../github/github-repo.ts';
import { buildFakeAdapters, FAKE_HOME, type FakeClone } from './fake-clones.ts';
import { type CapturedRun, runCaptured } from './run-captured.ts';

/**
 * Returns a function that runs a verb against a fixture registry, returning the captured run and the text of each tier
 * afterward. The base is passed as `--file` after the verb, so that an option missing its value stays the last
 * argument, and the local tier, written when the setup or the defaults give one, as `--local-file`, which a run that
 * passes `--local` also receives so that it can create the file. A run without GitHub facts or owner listings, from its
 * setup or the defaults, fails every GitHub read of that kind.
 */
export function buildRegistryRunner(defaults: {
  clones: Record<string, FakeClone>;
  github?: Record<string, GitHubFacts>;
  localRegistry?: string;
  owners?: Record<string, OwnerRepo[]>;
  registry: string;
}): (args: string[], setup?: RegistrySetup) => Promise<RegistryRun> {
  return async (args, setup = {}) => {
    const localRegistry = setup.localRegistry ?? defaults.localRegistry;
    using tree = createTempTree(
      {
        'repos.yaml': setup.registry ?? defaults.registry,
        ...(localRegistry !== undefined && { 'repos.local.yaml': localRegistry }),
      },
      { prefix: 'repo-tools-' },
    );
    const file = tree.resolve('repos.yaml');
    const localFile = tree.resolve('repos.local.yaml');
    const adapters = buildFakeAdapters(setup.clones ?? defaults.clones, setup.origins, setup.branch);
    const github = setup.github ?? defaults.github;
    const owners = setup.owners ?? defaults.owners;
    const localArgs = localRegistry !== undefined || args.includes('--local') ? ['--local-file', localFile] : [];
    const result = await runCaptured([...args.slice(0, 1), '--file', file, ...localArgs, ...args.slice(1)], {
      adapters,
      env: setup.env ?? { HOME: FAKE_HOME },
      ...(github !== undefined && { github: fakeGitHub(github) }),
      ...(owners !== undefined && { listOwnerRepos: fakeOwnerLister(owners) }),
    });
    return {
      localRegistryText: fs.existsSync(localFile) ? fs.readFileSync(localFile, 'utf8') : undefined,
      registryText: fs.readFileSync(file, 'utf8'),
      result,
    };
  };
}

/** The outcome of a run against a fixture registry. */
export interface RegistryRun {
  /** The local tier's text, or `undefined` when its file does not exist after the run. */
  localRegistryText: string | undefined;
  registryText: string;
  result: CapturedRun;
}

/** The fixture state of one run, each omitted field taking the runner's default. */
export interface RegistrySetup {
  branch?: string;
  clones?: Record<string, FakeClone>;
  /** The environment of the run, replacing the default that sets only `HOME`. */
  env?: Record<string, string>;
  github?: Record<string, GitHubFacts>;
  localRegistry?: string;
  origins?: Record<string, string>;
  /** The repos of each owner, by owner; listing any other owner fails. */
  owners?: Record<string, OwnerRepo[]>;
  registry?: string;
}

// region | Helpers

/** Returns a reader over the given facts, failing for a repo that they lack. */
function fakeGitHub(byRepo: Record<string, GitHubFacts>): GitHubReader {
  return (repo) => byRepo[repo] ?? 'no such repo';
}

/** Returns a lister over the given repos by owner, failing for an owner that they lack. */
function fakeOwnerLister(byOwner: Record<string, OwnerRepo[]>): GitHubOwnerLister {
  return (owner) => byOwner[owner] ?? 'no such owner';
}

// endregion | Helpers
