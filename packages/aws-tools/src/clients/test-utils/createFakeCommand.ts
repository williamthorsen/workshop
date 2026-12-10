import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

import { isRecord } from '@williamthorsen/toolbelt.objects';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';

/** A call that the fake received: its arguments, its stdin, and the `AWS_*` variables of its environment. */
export interface FakeCall {
  readonly args: string[];
  readonly awsEnv: Record<string, string>;
  readonly stdin: string;
}

/** A scratch `PATH` holding one fake command, and a reader of the calls that it received. */
export interface FakeCommand extends Disposable {
  /** An environment whose `PATH` holds only the fake, plus the given `AWS_*` variables. */
  readonly env: NodeJS.ProcessEnv;
  readonly readCalls: () => FakeCall[];
  readonly tree: TempTree;
}

/**
 * The reply to a call whose arguments start with `match`, ignoring the arguments that every call shares. The first
 * matching reply wins; a call without one exits 99.
 */
export interface FakeReply {
  readonly match: readonly string[];
  readonly status?: number;
  readonly stderr?: string;
  readonly stdout?: string;
}

/** Creates a fake `name` command that answers each call with the first matching reply and logs the call. */
export function createFakeCommand(
  name: string,
  replies: readonly FakeReply[],
  inheritedEnv: Record<string, string> = {},
): FakeCommand {
  const tree = createTempTree({ [`bin/${name}`]: `#!${process.execPath}\n${FAKE_SOURCE}` });
  chmodSync(tree.resolve(`bin/${name}`), 0o755);
  writeFileSync(tree.resolve('replies.json'), JSON.stringify(replies));
  const logPath = tree.resolve('calls.jsonl');

  return {
    env: {
      ...inheritedEnv,
      FAKE_LOG: logPath,
      FAKE_REPLIES: tree.resolve('replies.json'),
      PATH: tree.resolve('bin'),
    },
    readCalls: () => {
      if (!existsSync(logPath)) return [];
      return readFileSync(logPath, 'utf8')
        .split('\n')
        .filter((line) => line !== '')
        .map((line): unknown => JSON.parse(line))
        .filter(isFakeCall);
    },
    tree,
    [Symbol.dispose]: () => {
      tree[Symbol.dispose]();
    },
  };
}

// region | Helpers

/** Reports whether a logged value is a call of the fake. */
function isFakeCall(value: unknown): value is FakeCall {
  return (
    isRecord(value) &&
    Array.isArray(value['args']) &&
    value['args'].every((arg) => typeof arg === 'string') &&
    isRecord(value['awsEnv']) &&
    typeof value['stdin'] === 'string'
  );
}

const FAKE_SOURCE = String.raw`const fs = require('node:fs');
const args = process.argv.slice(2);
let stdin = '';
try { stdin = fs.readFileSync(0, 'utf8'); } catch {}
const awsEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => name.startsWith('AWS_')));
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args, awsEnv, stdin }) + '\n');
const replies = JSON.parse(fs.readFileSync(process.env.FAKE_REPLIES, 'utf8'));
const reply = replies.find((candidate) => candidate.match.every((arg, index) => args[index] === arg));
if (reply === undefined) {
  process.stderr.write('fake: no reply for ' + args.join(' ') + '\n');
  process.exit(99);
}
process.stdout.write(reply.stdout ?? '');
process.stderr.write(reply.stderr ?? '');
process.exit(reply.status ?? 0);
`;

// endregion | Helpers
