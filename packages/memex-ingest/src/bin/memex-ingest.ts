/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import fs from 'node:fs/promises';
import os from 'node:os';
import process from 'node:process';

import { ignoreBrokenPipes, installCrashHandler, readStreamText } from '@williamthorsen/toolbelt.cli/candidate';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';

import { createClaudeJudge } from '../judge/createClaudeJudge.ts';
import { isProcessRunning } from '../lock/acquireStateLock.ts';
import { run } from './run.ts';

installCrashHandler('memex-ingest');

ignoreBrokenPipes();

// Set rather than exit, so that buffered output reaches a pipe before the process ends.
process.exitCode = await run(
  process.argv.slice(2),
  {
    createJudge: (model) => createClaudeJudge({ model }),
    cwd: () => process.cwd(),
    host: os.hostname(),
    isProcessRunning,
    now: () => new Date(),
    pid: process.pid,
    readFile: (file) => fs.readFile(file, 'utf8'),
    readStdin: () => readStreamText(process.stdin),
    resolveVersion: () => resolveSelfVersion(import.meta.url),
  },
  { stderr: process.stderr, stdout: process.stdout },
);
