import { execFile } from 'node:child_process';

import type { CommandOutcome, CommandRunner } from './CommandRunner.ts';

/** The longest that a run waits for its after-commit command, so that a hung push cannot hold the state's lock. */
export const AFTER_COMMIT_TIMEOUT_MS = 10 * 60 * 1000;

/** How long a command may take to exit after the SIGTERM that the limit sends, before it receives SIGKILL. */
const KILL_GRACE_MS = 5000;

const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

/**
 * Returns a `CommandRunner` that runs a command through `execFile`, sends it SIGTERM once `timeoutMs` has passed, and
 * sends it SIGKILL if it is still running `killGraceMs` later.
 */
export function createCommandRunner(
  options: { readonly timeoutMs?: number; readonly killGraceMs?: number } = {},
): CommandRunner {
  const timeoutMs = options.timeoutMs ?? AFTER_COMMIT_TIMEOUT_MS;
  const killGraceMs = options.killGraceMs ?? KILL_GRACE_MS;
  return {
    run(argv, cwd) {
      const [file, ...args] = argv;
      if (file === undefined) return Promise.resolve({ status: 'errored', error: 'the command is empty', stderr: '' });
      const startedAt = Date.now();
      return new Promise((resolve) => {
        const child = execFile(
          file,
          args,
          { cwd, encoding: 'utf8', maxBuffer: MAX_OUTPUT_BYTES, timeout: timeoutMs },
          (error, _stdout, stderr) => {
            clearTimeout(escalation);
            resolve(readOutcome(error, stderr, Date.now() - startedAt >= timeoutMs));
          },
        );
        // `execFile` sends its kill signal once, so a command that handles SIGTERM would outlive the limit.
        const escalation = setTimeout(() => {
          if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
        }, timeoutMs + killGraceMs);
      });
    },
  };
}

// region | Helpers

/** Maps `execFile`'s callback error to an outcome; a string `code`, such as `ENOENT`, means that the run failed. */
function readOutcome(error: ExecFileError | null, stderr: string, pastLimit: boolean): CommandOutcome {
  if (error === null) return { status: 'exited', code: 0, stderr };
  if (error.killed === true && pastLimit) return { status: 'timed-out', stderr };
  if (typeof error.code === 'string') return { status: 'errored', error: error.message, stderr };
  if (typeof error.code === 'number') return { status: 'exited', code: error.code, stderr };
  if (typeof error.signal === 'string') return { status: 'signaled', signal: error.signal, stderr };
  return { status: 'errored', error: error.message, stderr };
}

/** The fields of `execFile`'s callback error that `readOutcome` reads. */
interface ExecFileError extends Error {
  readonly code?: string | number | null;
  readonly killed?: boolean;
  readonly signal?: NodeJS.Signals | null;
}

// endregion | Helpers
