/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import fs from 'node:fs';
import os from 'node:os';
import process from 'node:process';

import { createTokenTransport } from '@williamthorsen/toolbelt.atlassian/candidate';
import { ignoreBrokenPipes, installCrashHandler, readStreamText } from '@williamthorsen/toolbelt.cli/candidate';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';
import { createKeychainStore, promptSecret } from '@williamthorsen/toolbelt.secrets/candidate';

import { readTextFileIfExists, writeTextFile } from './file-effects.ts';
import { findSpecPath } from './findSpecPath.ts';
import { listWorktreeBranches, readMainWorktreeRoot, readOriginUrl } from './git-effects.ts';
import { listRegisteredRepos } from './registry-effects.ts';
import { PROGRAM_NAME } from './reportFailures.ts';
import { run } from './run.ts';

installCrashHandler(PROGRAM_NAME);

ignoreBrokenPipes();

process.exitCode = await run(process.argv.slice(2), {
  createRequest: (options) => createTokenTransport(options),
  createStore: () => createKeychainStore(),
  cwd: () => process.cwd(),
  env: process.env,
  fetch,
  findSpecPath: (fromDir) => findSpecPath(fromDir),
  homeDir: () => os.homedir(),
  isStdinTty: () => process.stdin.isTTY,
  listRegisteredRepos: () => listRegisteredRepos(),
  listWorktreeBranches: (dir) => listWorktreeBranches(dir),
  now: () => Date.now(),
  promptSecret: () => promptSecret(process.stdin, process.stderr),
  readMainWorktreeRoot: (dir) => readMainWorktreeRoot(dir),
  readOriginUrl: (dir) => readOriginUrl(dir),
  readStdin: () => readStreamText(process.stdin),
  readTextFile: (filePath) => fs.readFileSync(filePath, 'utf8'),
  readTextFileIfExists: (filePath) => readTextFileIfExists(filePath),
  resolveVersion: () => resolveSelfVersion(import.meta.url),
  write: (text) => void process.stdout.write(text),
  writeError: (text) => void process.stderr.write(text),
  writeTextFile: (filePath, text) => {
    writeTextFile(filePath, text);
  },
});
