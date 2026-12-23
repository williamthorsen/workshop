/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';

import {
  findPlistPath,
  installAgent,
  readAgentState,
  resolveHomebrewBin,
  uninstallAgent,
} from '@williamthorsen/launchd-agent';
import { ignoreBrokenPipes, installCrashHandler, readStreamText } from '@williamthorsen/toolbelt.cli/candidate';
import { findExecutableOnPath } from '@williamthorsen/toolbelt.nodejs/candidate';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';
import { createKeychainStore, promptSecret } from '@williamthorsen/toolbelt.secrets/candidate';

import { readUserConfig } from '../config/readUserConfig.ts';
import { runConsumerCli } from '../consumers/runConsumerCli.ts';
import { findCheckRecordPath, readLastCompleted, writeLastCompleted } from '../expiry-check/checkRecord.ts';
import { postNotification } from '../expiry-check/postNotification.ts';
import { readPlistProgram } from '../expiry-check/readPlistProgram.ts';
import { runsScript } from '../expiry-check/runsScript.ts';
import { VERCEL_API_URL } from '../issuers/vercelTokens.ts';
import { createOnePasswordStore, type OnePasswordStore } from '../onepassword/createOnePasswordStore.ts';
import { runOp } from '../onepassword/runOp.ts';
import { resolveToken } from '../onepassword/service-account-token.ts';
import { openDevToolsPage } from '../portable/openDevToolsPage.ts';
import { runChild, runProducer } from './childProcess.ts';
import type { ResolvedAgentProgram } from './expiryCheckCommand.ts';
import { PROGRAM_NAME } from './reportFailures.ts';
import { run } from './run.ts';

installCrashHandler(PROGRAM_NAME);

ignoreBrokenPipes();

const homeDir = os.homedir();
const checkRecordPath = findCheckRecordPath(homeDir);

const { exitCode, stderr, stdout } = await run(process.argv.slice(2), {
  agent: {
    findPlistPath,
    install: installAgent,
    readProgram: (label) => readPlistProgram(findPlistPath(label)),
    readState: readAgentState,
    uninstall: uninstallAgent,
  },
  checkRecord: {
    read: () => readLastCompleted(checkRecordPath),
    write: (time) => writeLastCompleted(checkRecordPath, time),
  },
  createStore: (selection) => {
    if (selection.backend === '1password') return openOnePasswordStore(selection.vault);

    return selection.keychain === undefined
      ? createKeychainStore()
      : createKeychainStore({ keychain: selection.keychain });
  },
  env: process.env,
  fetch: fetch,
  fileExists: existsSync,
  homeDir,
  isStdinTty: () => process.stdin.isTTY,
  now: () => new Date(),
  openDevToolsPage,
  openOnePasswordStore,
  postNotification: (notice) => postNotification(notice),
  promptSecret: () => promptSecret(process.stdin, process.stderr),
  readStdin: () => readStreamText(process.stdin),
  readUserConfig: (configPath) => readUserConfig({ configPath, homeDir }),
  resolveAgentProgram,
  resolveVersion: () => resolveSelfVersion(import.meta.url),
  runChild,
  runConsumerCli,
  runOp,
  runProducer,
  sleep: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  vercelApiUrl: process.env['THOR_SECRET_VERCEL_API_URL'] ?? VERCEL_API_URL,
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

/**
 * Locates the program for the expiry check's agent: the `thor-secret` on `PATH` when it runs this script, since a
 * package manager keeps that launcher's path across upgrades, and this script otherwise.
 */
async function resolveAgentProgram(): Promise<ResolvedAgentProgram> {
  const scriptPath = path.resolve(process.argv[1] ?? '');
  const launcher = findExecutableOnPath(PROGRAM_NAME, (process.env['PATH'] ?? '').split(path.delimiter));

  return {
    homebrewBin: await resolveHomebrewBin(),
    nodePath: process.execPath,
    program:
      launcher !== undefined && runsScript(launcher, scriptPath)
        ? { kind: 'shim', path: launcher }
        : { kind: 'script', path: scriptPath },
  };
}

// endregion | Helpers
