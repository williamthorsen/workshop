/* eslint n/hashbang: off -- this is the CLI entrypoint; the build prepends the hashbang. */

import os from 'node:os';
import process from 'node:process';
import { setTimeout as sleep } from 'node:timers/promises';

import { ignoreBrokenPipes, installCrashHandler } from '@williamthorsen/toolbelt.cli/candidate';
import { resolveSelfVersion } from '@williamthorsen/toolbelt.packaging';

import { createAwsClient } from '../clients/aws/createAwsClient.ts';
import { createVercelClient } from '../clients/vercel/createVercelClient.ts';
import { createPendingKeyStore, resolvePendingKeyDir } from '../ses/createPendingKeyStore.ts';
import { run } from './run.ts';

installCrashHandler('thor-aws');

ignoreBrokenPipes();

// Set rather than exit, so that buffered output reaches a pipe before the process ends.
process.exitCode = await run(
  process.argv.slice(2),
  {
    createAwsClient: ({ profile, region }) => createAwsClient({ env: process.env, profile, region }),
    createVercelClient: ({ scope }) => createVercelClient({ env: process.env, scope }),
    pendingKeys: createPendingKeyStore(resolvePendingKeyDir(process.env, os.homedir())),
    resolveVersion: () => resolveSelfVersion(import.meta.url),
    sleep: async (ms) => {
      await sleep(ms);
    },
  },
  { stderr: process.stderr, stdout: process.stdout },
);
