import { type ChildProcess, spawn } from 'node:child_process';
import process from 'node:process';

import type { ChildOutcome, ProducerOutcome } from './run.ts';

/** The signals that this process passes on to a running child; the terminal delivers SIGINT to the child itself. */
const FORWARDED_SIGNALS: readonly NodeJS.Signals[] = ['SIGHUP', 'SIGTERM'];

/**
 * Runs a command with inherited stdio and the variables added to this process's environment, forwarding SIGHUP
 * and SIGTERM to it and ignoring SIGINT until it ends, so that this process outlives the child and reports its
 * status.
 */
export function runChild(
  command: string,
  args: readonly string[],
  variables: Readonly<Record<string, string>>,
): Promise<ChildOutcome> {
  return new Promise((resolve) => {
    function forward(signal: NodeJS.Signals): void {
      child.kill(signal);
    }
    function release(): void {
      for (const signal of FORWARDED_SIGNALS) process.off(signal, forward);
      process.off('SIGINT', ignoreSignal);
    }
    // Install the handlers before the spawn: A signal that arrives after the spawn and before the handlers would
    // end this process and orphan the child. A listener runs only after this block returns, when `child` is set.
    for (const signal of FORWARDED_SIGNALS) process.on(signal, forward);
    process.on('SIGINT', ignoreSignal);

    let child: ChildProcess;
    try {
      child = spawn(command, args, { env: { ...process.env, ...variables }, stdio: 'inherit' });
    } catch (error) {
      release();
      throw error;
    }

    child.once('error', (error: NodeJS.ErrnoException) => {
      release();
      resolve({ spawnError: error.code === 'ENOENT' ? 'not-found' : 'not-executable' });
    });
    child.once('exit', (exitCode, signal) => {
      release();
      resolve(signal === null ? { exitCode: exitCode ?? 1 } : { signal });
    });
  });
}

/** Runs a shell command with stdin closed, capturing stdout as UTF-8 and draining stderr without keeping it. */
export function runProducer(command: string): Promise<ProducerOutcome> {
  return new Promise((resolve, reject) => {
    const producer = spawn(command, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks: Buffer[] = [];

    producer.stdout.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    producer.stderr.resume();
    producer.once('error', reject);
    producer.once('close', (exitCode, signal) => {
      const stdout = Buffer.concat(chunks).toString('utf8');
      resolve(signal === null ? { exitCode: exitCode ?? 1, stdout } : { signal, stdout });
    });
  });
}

// region | Helpers

/** Keeps a signal from ending this process while the child that also receives it decides how to end. */
function ignoreSignal(): void {}

// endregion | Helpers
