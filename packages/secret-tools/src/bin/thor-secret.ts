/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import os from 'node:os';
import process from 'node:process';

import { ignoreBrokenPipes, installCrashHandler, readStreamText } from '@williamthorsen/toolbelt.cli/candidate';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';
import { createKeychainStore, promptSecret } from '@williamthorsen/toolbelt.secrets/candidate';

import { readUserConfig } from '../config/readUserConfig.ts';
import { runConsumerCli } from '../consumers/runConsumerCli.ts';
import { createOnePasswordStore, type OnePasswordStore } from '../onepassword/createOnePasswordStore.ts';
import { runOp } from '../onepassword/runOp.ts';
import { resolveToken } from '../onepassword/service-account-token.ts';
import { runChild, runProducer } from './childProcess.ts';
import { PROGRAM_NAME } from './reportFailures.ts';
import { run } from './run.ts';

installCrashHandler(PROGRAM_NAME);

ignoreBrokenPipes();

const { exitCode, stderr, stdout } = await run(process.argv.slice(2), {
  createStore: (selection) => {
    if (selection.backend === '1password') return openOnePasswordStore(selection.vault);

    return selection.keychain === undefined
      ? createKeychainStore()
      : createKeychainStore({ keychain: selection.keychain });
  },
  env: process.env,
  isStdinTty: () => process.stdin.isTTY,
  now: () => new Date(),
  openOnePasswordStore,
  promptSecret: () => promptSecret(process.stdin, process.stderr),
  readStdin: () => readStreamText(process.stdin),
  readUserConfig: (configPath) => readUserConfig({ configPath, homeDir: os.homedir() }),
  resolveVersion: () => resolveSelfVersion(import.meta.url),
  runChild,
  runConsumerCli,
  runOp,
  runProducer,
});

if (stdout !== '') process.stdout.write(stdout);
if (stderr !== '') process.stderr.write(stderr);

// Set rather than exit, so that buffered output reaches a pipe before the process ends.
process.exitCode = exitCode;

// region | Helpers

/** Opens the 1Password store over the vault, as the service account whose token the environment or keychain holds. */
function openOnePasswordStore(vault: string): OnePasswordStore {
  return createOnePasswordStore({
    resolveToken: () => resolveToken(process.env, () => createKeychainStore()),
    runOp,
    vault,
  });
}

// endregion | Helpers
