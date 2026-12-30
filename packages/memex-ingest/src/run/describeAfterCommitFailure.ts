import type { CommandOutcome } from '../commit/CommandRunner.ts';

/** The lines of an `after-commit` command's stderr that a failure reports. */
const AFTER_COMMIT_STDERR_LINES = 20;

/** Describes an `after-commit` command that did not exit with code 0, with the last lines of its stderr. */
export function describeAfterCommitFailure(
  message: string,
  argv: readonly string[],
  outcome: CommandOutcome,
  hash: string,
): string {
  const ending = describeEnding(outcome);
  const lines = outcome.stderr.trimEnd().split('\n').slice(-AFTER_COMMIT_STDERR_LINES);
  const stderr = outcome.stderr.trim() === '' ? '' : `\n${lines.map((line) => `  ${line}`).join('\n')}`;
  return `${message}: after-commit command ${argv.join(' ')} ${ending} after commit ${hash.slice(0, 7)}${stderr}`;
}

// region | Helpers

/** Describes how a command ended, as the clause that follows its name. */
function describeEnding(outcome: CommandOutcome): string {
  switch (outcome.status) {
    case 'exited':
      return `exited with code ${outcome.code}`;
    case 'signaled':
      return `was killed by ${outcome.signal}`;
    case 'timed-out':
      return 'timed out';
    case 'errored':
      return `failed: ${outcome.error}`;
  }
}

// endregion | Helpers
