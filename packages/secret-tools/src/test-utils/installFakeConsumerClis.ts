import { chmodSync } from 'node:fs';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';

const FAKE_CLI_SOURCE = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const program = path.basename(process.argv[1]);
const args = process.argv.slice(2);
const command = [program, ...args.slice(0, 2)].join(' ');
const stdin = fs.fstatSync(0).isFIFO() || fs.fstatSync(0).isSocket() ? fs.readFileSync(0, 'utf8') : '';
fs.appendFileSync(process.env.FAKE_CLI_LOG, JSON.stringify({ args, program, stdin }) + '\n');

if (command === process.env.FAKE_CLI_FAIL) {
  process.stderr.write('HTTP 403: Resource not accessible by integration\n');
  process.exitCode = 1;
} else if (command === 'gh secret set') {
  // Succeed silently, as gh does when it reads the value from a pipe.
} else if (command === 'vercel env ls') {
  process.stdout.write(fs.readFileSync(process.env.FAKE_VERCEL_ENVS, 'utf8'));
} else if (command === 'vercel env add') {
  const state = JSON.parse(fs.readFileSync(process.env.FAKE_VERCEL_ENVS, 'utf8'));
  const others = state.envs.filter((entry) => entry.key !== args[2]);
  const updatedAt = Math.max(0, ...state.envs.map((entry) => entry.updatedAt)) + 1;
  others.push({ createdAt: 1, key: args[2], target: ['production', 'preview'], updatedAt });
  fs.writeFileSync(process.env.FAKE_VERCEL_ENVS, JSON.stringify({ envs: others }));
} else if (program === 'vercel' && args[0] === 'api') {
  const url = fs.readFileSync(process.env.FAKE_VERCEL_DEPLOYMENT, 'utf8');
  process.stdout.write(JSON.stringify({ targets: { production: { readyState: 'READY', url } } }));
} else if (program === 'vercel' && args[0] === 'redeploy') {
  const url = 'redeployed-' + fs.readFileSync(process.env.FAKE_VERCEL_DEPLOYMENT, 'utf8');
  fs.writeFileSync(process.env.FAKE_VERCEL_DEPLOYMENT, url);
  process.stdout.write('https://' + url + '\n');
} else {
  process.stderr.write('fake ' + program + ': unknown command: ' + args.join(' ') + '\n');
  process.exitCode = 64;
}
`;

/**
 * Installs fake `gh` and `vercel` programs in a scratch directory. Each logs its arguments and its stdin. `gh secret
 * set` succeeds, `vercel env ls` prints the variables that the fake holds, which start empty, and `vercel env add`
 * replaces its variable with one entry for Production and Preview whose `updatedAt` is later than every other.
 * `vercel api` prints a production deployment, which `vercel redeploy` replaces with a new one.
 */
export function installFakeConsumerClis({
  failingCommand,
}: { failingCommand?: string } = {}): InstalledFakeConsumerClis {
  const tree = createTempTree({
    'bin/gh': `#!${process.execPath}\n${FAKE_CLI_SOURCE}`,
    'bin/vercel': `#!${process.execPath}\n${FAKE_CLI_SOURCE}`,
    'calls.jsonl': '',
    'vercel-deployment.txt': 'project-abc.vercel.app',
    'vercel-envs.json': JSON.stringify({ envs: [] }),
  });
  chmodSync(tree.resolve('bin/gh'), 0o755);
  chmodSync(tree.resolve('bin/vercel'), 0o755);

  return {
    binDir: tree.resolve('bin'),
    env: {
      FAKE_CLI_FAIL: failingCommand ?? '',
      FAKE_CLI_LOG: tree.resolve('calls.jsonl'),
      FAKE_VERCEL_DEPLOYMENT: tree.resolve('vercel-deployment.txt'),
      FAKE_VERCEL_ENVS: tree.resolve('vercel-envs.json'),
    },
    readCalls: () =>
      tree
        .read('calls.jsonl')
        .split('\n')
        .filter((line) => line !== '')
        .map((line) => parseCall(line)),
    tree,
    [Symbol.dispose]: () => {
      tree[Symbol.dispose]();
    },
  };
}

/** What a fake program observed on one invocation. */
export interface FakeConsumerCliProgramCall {
  readonly args: string[];
  readonly program: string;
  readonly stdin: string;
}

/** A scratch directory that holds a fake `gh` and `vercel`, with a reader for what they observed. */
export interface InstalledFakeConsumerClis extends Disposable {
  /** The directory to put on `PATH`. */
  readonly binDir: string;
  /** The fakes' settings, for the environment of the program under test. */
  readonly env: Record<string, string>;
  readonly readCalls: () => FakeConsumerCliProgramCall[];
  readonly tree: TempTree;
}

// region | Helpers

/** Reports whether a parsed value is a logged call. */
function isProgramCall(value: unknown): value is FakeConsumerCliProgramCall {
  if (typeof value !== 'object' || value === null) return false;
  if (!('args' in value) || !('program' in value) || !('stdin' in value)) return false;

  return (
    Array.isArray(value.args) &&
    value.args.every((item) => typeof item === 'string') &&
    typeof value.program === 'string' &&
    typeof value.stdin === 'string'
  );
}

/** Parses one logged call. */
function parseCall(line: string): FakeConsumerCliProgramCall {
  const parsed: unknown = JSON.parse(line);
  if (!isProgramCall(parsed)) throw new Error(`Unexpected fake CLI log line: ${line}`);

  return parsed;
}

// endregion | Helpers
