import { chmodSync } from 'node:fs';
import path from 'node:path';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';

const FIXTURES_DIR = path.join(import.meta.dirname, '../onepassword/test-utils/fixtures');

const FAKE_OP_SOURCE = String.raw`
const fs = require('node:fs');
const path = require('node:path');
const args = process.argv.slice(2);
const command = args.slice(0, 2).join(' ');
// The real op reads an item's JSON from stdin only when stdin is a FIFO.
const stdin = fs.fstatSync(0).isFIFO() ? fs.readFileSync(0, 'utf8') : '';
fs.appendFileSync(
  process.env.FAKE_OP_LOG,
  JSON.stringify({
    args,
    hasConnectVariables: 'OP_CONNECT_HOST' in process.env || 'OP_CONNECT_TOKEN' in process.env,
    stdin,
    token: process.env.OP_SERVICE_ACCOUNT_TOKEN ?? null,
  }) + '\n',
);

function printFixture(name) {
  process.stdout.write(fs.readFileSync(path.join(process.env.FAKE_OP_FIXTURES, name), 'utf8'));
}

if (command === process.env.FAKE_OP_FAIL) {
  process.stderr.write('[ERROR] 2026/12/23 05:00:56 Too many requests.\nRetry later.\n');
  process.exitCode = 1;
} else if (command === 'item list') {
  printFixture('item-list.json');
} else if (command === 'item get') {
  printFixture(process.env.FAKE_OP_ITEM_FIXTURE);
} else if (command === 'vault get') {
  printFixture('vault.json');
} else if (command === 'item create' && stdin === '') {
  process.stderr.write("[ERROR] 2026/12/23 05:08:42 provide the item category with '--category' flag\n");
  process.exitCode = 1;
} else if (command === 'item edit' && stdin === '') {
  process.stderr.write('[ERROR] 2026/12/23 05:08:42 nothing to edit\n');
  process.exitCode = 1;
} else if (command !== 'item create' && command !== 'item edit' && command !== 'item delete') {
  process.stderr.write('fake op: unknown command: ' + args.join(' ') + '\n');
  process.exitCode = 64;
}
`;

/**
 * Installs a fake `op` program in a scratch directory. It logs each invocation's arguments, stdin, and token, and
 * answers a list, a read, and a vault lookup with the captured fixtures: The vault holds one item, read from
 * `itemFixture`, whose title is `FAKE_OP_ITEM_TITLE` and whose credential is `FAKE_OP_CREDENTIAL`. A deletion succeeds
 * and prints nothing, and so does a creation or an edit whose JSON arrives through a FIFO, the only stdin from which
 * the real `op` reads one.
 */
export function installFakeOp({
  failingCommand,
  itemFixture = 'item.json',
}: { failingCommand?: string; itemFixture?: string } = {}): InstalledFakeOp {
  const tree = createTempTree({ 'bin/op': `#!${process.execPath}\n${FAKE_OP_SOURCE}`, 'calls.jsonl': '' });
  chmodSync(tree.resolve('bin/op'), 0o755);

  return {
    binDir: tree.resolve('bin'),
    env: {
      FAKE_OP_FAIL: failingCommand ?? '',
      FAKE_OP_FIXTURES: FIXTURES_DIR,
      FAKE_OP_ITEM_FIXTURE: itemFixture,
      FAKE_OP_LOG: tree.resolve('calls.jsonl'),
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

/** The credential of the one item that the fake holds, as the item fixture states it. */
export const FAKE_OP_CREDENTIAL = 'PLACEHOLDER-VALUE';

/** The ID of the one item that the fake holds. */
export const FAKE_OP_ITEM_ID = 'itemaaaaaaaaaaaaaaaaaaaaaa';

/** The title of the one item that the fake holds, which is the address `example-service:example-account`. */
export const FAKE_OP_ITEM_TITLE = 'example-service:example-account';

/** What the fake `op` observed on one invocation. */
export interface FakeOpProgramCall {
  readonly args: string[];
  /** Whether a 1Password Connect variable was set, which would make a real `op` ignore the token. */
  readonly hasConnectVariables: boolean;
  readonly stdin: string;

  readonly token: string | null;
}

/** A scratch directory that holds a fake `op`, with a reader for what the fake observed. */
export interface InstalledFakeOp extends Disposable {
  /** The directory to put first on `PATH`. */
  readonly binDir: string;
  /** The fake's settings, for the environment of the program under test. */
  readonly env: Record<string, string>;
  readonly readCalls: () => FakeOpProgramCall[];
  readonly tree: TempTree;
}

// region | Helpers

/** Reports whether a parsed value is a logged call. */
function isFakeOpProgramCall(value: unknown): value is FakeOpProgramCall {
  if (typeof value !== 'object' || value === null) return false;
  if (!('args' in value) || !('hasConnectVariables' in value) || !('stdin' in value) || !('token' in value)) {
    return false;
  }

  return (
    Array.isArray(value.args) &&
    value.args.every((item) => typeof item === 'string') &&
    typeof value.hasConnectVariables === 'boolean' &&
    typeof value.stdin === 'string' &&
    (typeof value.token === 'string' || value.token === null)
  );
}

/** Parses one logged call. */
function parseCall(line: string): FakeOpProgramCall {
  const parsed: unknown = JSON.parse(line);
  if (!isFakeOpProgramCall(parsed)) throw new Error(`Unexpected fake op log line: ${line}`);

  return parsed;
}

// endregion | Helpers
