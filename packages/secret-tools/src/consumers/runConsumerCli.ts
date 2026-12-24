import { spawnSync } from 'node:child_process';

import { describeError } from '@williamthorsen/toolbelt.errors';

/**
 * Runs `gh` or `vercel` from this process's `PATH` and waits for it to end, or until `timeoutMilliseconds` when it
 * is given. A value reaches the program on stdin alone, and stdin is closed when `stdin` is omitted, so that a program
 * never waits on a prompt.
 */
export function runConsumerCli(
  program: ConsumerProgram,
  args: readonly string[],
  { stdin, timeoutMilliseconds }: ConsumerCliOptions = {},
): ConsumerCliResult {
  const result = spawnSync(program, args, {
    encoding: 'utf8',
    input: stdin,
    maxBuffer: MAX_OUTPUT_BYTES,
    stdio: [stdin === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    ...(timeoutMilliseconds !== undefined && { timeout: timeoutMilliseconds }),
  });

  if (result.error !== undefined) {
    if ('code' in result.error && result.error.code === 'ENOENT') return { kind: 'missing' };
    if ('code' in result.error && result.error.code === 'ETIMEDOUT') {
      return { kind: 'failed', detail: `did not finish within ${Math.ceil((timeoutMilliseconds ?? 0) / 1000)} s` };
    }

    return { kind: 'failed', detail: `could not be run (${describeError(result.error)})` };
  }
  if (result.status === null) return { kind: 'failed', detail: `was killed by ${result.signal ?? 'a signal'}` };

  return { kind: 'ran', status: result.status, stderr: result.stderr, stdout: result.stdout };
}

/** What a run of a consumer's program takes besides its arguments. */
export interface ConsumerCliOptions {
  /** The value to pass on stdin. */
  readonly stdin?: string;
  /** Ends the program when it runs longer. */
  readonly timeoutMilliseconds?: number;
}

/** How one run of a consumer's program ended: not found, not run to an exit status, or exited. */
export type ConsumerCliResult =
  | { readonly kind: 'failed'; readonly detail: string }
  | { readonly kind: 'missing' }
  | { readonly kind: 'ran'; readonly status: number; readonly stderr: string; readonly stdout: string };

/** The programs through which a value reaches its consumers. */
export type ConsumerProgram = 'gh' | 'vercel';

/** Runs a consumer's program, as `runConsumerCli` does; a test supplies in-memory fakes. */
export type RunConsumerCli = (
  program: ConsumerProgram,
  args: readonly string[],
  options?: ConsumerCliOptions,
) => ConsumerCliResult;

// region | Helpers

/** The ceiling on what one run may print, which a listing of a project's many variables approaches first. */
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

// endregion | Helpers
