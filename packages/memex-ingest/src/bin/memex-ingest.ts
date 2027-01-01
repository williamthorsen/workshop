/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import process from 'node:process';

import { createDecisionClient } from '@williamthorsen/decision-tools';
import { ignoreBrokenPipes, installCrashHandler, readStreamText } from '@williamthorsen/toolbelt.cli/candidate';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';
import { createKeychainStore } from '@williamthorsen/toolbelt.secrets/candidate';

import { createClaudeJudge } from '../judge/createClaudeJudge.ts';
import { isProcessRunning } from '../lock/acquireStateLock.ts';
import { listenForRedirect } from '../oauth/listenForRedirect.ts';
import { run } from './run.ts';
import { writeFileAtomically } from './writeFileAtomically.ts';

installCrashHandler('memex-ingest');

ignoreBrokenPipes();

// Set rather than exit, so that buffered output reaches a pipe before the process ends.
process.exitCode = await run(
  process.argv.slice(2),
  {
    createDecisionClient: (endpoint) => createDecisionClient({ endpoint }),
    createJudge: (model) => createClaudeJudge({ model }),
    createStore: () => createKeychainStore(),
    cwd: () => process.cwd(),
    fetch,
    host: os.hostname(),
    isProcessRunning,
    listenForRedirect,
    now: () => new Date(),
    openUrl,
    pid: process.pid,
    readFile: (file) => fs.readFile(file, 'utf8'),
    readStdin: () => readStreamText(process.stdin),
    resolveVersion: () => resolveSelfVersion(import.meta.url),
    writeFile: (file, text) => writeFileAtomically(file, text, process.pid),
  },
  { stderr: process.stderr, stdout: process.stdout },
);

// region | Helpers

/** Opens a URL with macOS `open`, without waiting for it and ignoring a failure, since the URL is also printed. */
function openUrl(url: string): void {
  const child = spawn('open', [url], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

// endregion | Helpers
