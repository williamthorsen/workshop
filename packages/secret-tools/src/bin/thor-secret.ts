/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import os from 'node:os';
import process from 'node:process';

import { ignoreBrokenPipes, installCrashHandler, readStreamText } from '@williamthorsen/toolbelt.cli/candidate';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';
import { createKeychainStore, promptSecret, SecretStoreError } from '@williamthorsen/toolbelt.secrets/candidate';

import { readUserConfig } from '../config/readUserConfig.ts';
import { runChild, runProducer } from './childProcess.ts';
import { PROGRAM_NAME, run } from './run.ts';

installCrashHandler(PROGRAM_NAME);

ignoreBrokenPipes();

const { exitCode, stderr, stdout } = await run(process.argv.slice(2), {
  createStore: (selection) => {
    if (selection.backend === '1password') throw new SecretStoreError('The 1password backend is not implemented.');

    return selection.keychain === undefined
      ? createKeychainStore()
      : createKeychainStore({ keychain: selection.keychain });
  },
  isStdinTty: () => process.stdin.isTTY,
  promptSecret: () => promptSecret(process.stdin, process.stderr),
  readStdin: () => readStreamText(process.stdin),
  readUserConfig: (configPath) => readUserConfig({ configPath, homeDir: os.homedir() }),
  resolveVersion: () => resolveSelfVersion(import.meta.url),
  runChild,
  runProducer,
});

if (stdout !== '') process.stdout.write(stdout);
if (stderr !== '') process.stderr.write(stderr);

// Set rather than exit, so that buffered output reaches a pipe before the process ends.
process.exitCode = exitCode;
