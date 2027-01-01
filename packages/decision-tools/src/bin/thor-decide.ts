/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import os from 'node:os';
import process from 'node:process';

import { ignoreBrokenPipes, installCrashHandler } from '@williamthorsen/toolbelt.cli/candidate';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';

import { CATALOGUE } from '../catalogue/catalogue.ts';
import { buildRunnerEffects } from '../runner/node-effects.ts';
import { run } from './run.ts';

installCrashHandler('thor-decide');

ignoreBrokenPipes();

// Set rather than exit, so that buffered output reaches a pipe before the process ends.
process.exitCode = await run(
  process.argv.slice(2),
  {
    arch: process.arch,
    catalogue: CATALOGUE,
    cwd: process.cwd(),
    env: process.env,
    homeDir: os.homedir(),
    platform: process.platform,
    buildRunnerEffects,
    resolveVersion: () => resolveSelfVersion(import.meta.url),
  },
  { stderr: process.stderr, stdout: process.stdout },
);
