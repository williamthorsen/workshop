import type { OpResult } from './runOp.ts';

/**
 * Describes a failed run of `op` by the first line of its stderr that is not blank, without the `[ERROR]` tag and
 * the timestamp that `op` puts before it, or by its exit status when it reported nothing.
 */
export function describeOpFailure({ status, stderr }: OpResult): string {
  const line = stderr.split('\n').find((candidate) => candidate.trim() !== '');

  return line === undefined
    ? `\`op\` exited ${status} and reported nothing.`
    : line.trim().replace(LOG_PREFIX_PATTERN, '');
}

// region | Helpers

/** Matches the prefix of a line that `op` logs, such as `[ERROR] 2026/12/23 05:00:56 `. */
const LOG_PREFIX_PATTERN = /^\[[A-Z]+\] \d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2} /;

// endregion | Helpers
