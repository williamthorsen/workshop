const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86_400;
const SECONDS_PER_MONTH = 30 * SECONDS_PER_DAY;
const SECONDS_PER_YEAR = 365 * SECONDS_PER_DAY;

/**
 * Formats the time elapsed from a timestamp to `now` as an approximate age, such as `~2d ago`, flooring to the
 * largest unit that fits, with 30-day months and 365-day years. An age under a minute, or a timestamp after `now`,
 * reads `<1m ago`. Returns `undefined` when the timestamp does not parse.
 *
 * @internal
 */
export function formatRelativeAge(timestamp: string, now: number): string | undefined {
  const then = Date.parse(timestamp);
  if (Number.isNaN(then)) return undefined;

  const seconds = (now - then) / 1000;
  if (seconds < SECONDS_PER_MINUTE) return '<1m ago';
  if (seconds < SECONDS_PER_HOUR) return formatApproximate(seconds / SECONDS_PER_MINUTE, 'm');
  if (seconds < SECONDS_PER_DAY) return formatApproximate(seconds / SECONDS_PER_HOUR, 'h');
  if (seconds < SECONDS_PER_MONTH) return formatApproximate(seconds / SECONDS_PER_DAY, 'd');
  if (seconds < SECONDS_PER_YEAR) return formatApproximate(seconds / SECONDS_PER_MONTH, 'mo');

  return formatApproximate(seconds / SECONDS_PER_YEAR, 'y');
}

// region | Helpers

/** Writes a count of units, floored, as `~{count}{unit} ago`. */
function formatApproximate(count: number, unit: string): string {
  return `~${Math.floor(count)}${unit} ago`;
}

// endregion | Helpers
