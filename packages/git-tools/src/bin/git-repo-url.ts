/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import process from 'node:process';

import { ignoreBrokenPipes, installCrashHandler } from '@williamthorsen/toolbelt.cli/candidate';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';

import { checkWorkTree, readRemoteUrl, resolveCommit } from './read-remote-url.ts';
import { runGitRepoUrl } from './run-git-repo-url.ts';

installCrashHandler('git-repo-url');

ignoreBrokenPipes();

const { exitCode, stderr, stdout } = await runGitRepoUrl(process.argv.slice(2), {
  checkWorkTree: () => checkWorkTree(),
  readRemoteUrl: (remote) => readRemoteUrl(remote),
  resolveCommit: (ref) => resolveCommit(ref),
  resolveVersion: () => resolveSelfVersion(import.meta.url),
});

if (stdout !== '') process.stdout.write(stdout);
if (stderr !== '') process.stderr.write(stderr);

// Set rather than exit, so that buffered output reaches a pipe before the process ends.
process.exitCode = exitCode;
