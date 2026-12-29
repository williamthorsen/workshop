/** The moments that a `when` value stands for, in epoch milliseconds, with an exclusive end. */
export interface WhenSpan {
  readonly start: number;
  /** The first moment after the span; equal to `start` for a timestamp, which stands for one instant. */
  readonly end: number;
}

/**
 * Reads a `when` value as the span of UTC moments that it stands for: a timestamp as its instant, and a date, a
 * month, or a year as its whole span. Returns `undefined` for a value that is not one of those forms, or that names
 * a date or a time that does not exist, such as `2026-02-30`.
 */
export function readWhenSpan(value: unknown): WhenSpan | undefined {
  if (typeof value !== 'string') return undefined;
  const groups = WHEN.exec(value)?.groups;
  if (groups === undefined) return undefined;
  const year = Number(groups['year']);
  const month = Number(groups['month'] ?? '1');
  const day = Number(groups['day'] ?? '1');
  if (!isRealDay(year, month, day)) return undefined;
  if (groups['hour'] !== undefined) return readInstant(year, month, day, groups);
  if (groups['day'] !== undefined) return toSpan(year, month, day, year, month, day + 1);
  if (groups['month'] !== undefined) return toSpan(year, month, 1, year, month + 1, 1);
  return toSpan(year, 1, 1, year + 1, 1, 1);
}

// region | Helpers

/** A year, a month, a date, or a UTC timestamp, each form extending the one before it. */
const WHEN =
  /^(?<year>\d{4})(?:-(?<month>\d{2})(?:-(?<day>\d{2})(?:T(?<hour>\d{2}):(?<minute>\d{2}):(?<second>\d{2})(?<fraction>\.\d+)?Z)?)?)?$/;

/** Returns whether the components name a real day, which `Date.UTC` would otherwise roll into the next month. */
function isRealDay(year: number, month: number, day: number): boolean {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** Returns the instant of a timestamp on the given day, or `undefined` when its time of day is out of range. */
function readInstant(
  year: number,
  month: number,
  day: number,
  groups: Record<string, string | undefined>,
): WhenSpan | undefined {
  const hour = Number(groups['hour']);
  const minute = Number(groups['minute']);
  const second = Number(groups['second']);
  if (hour > 23 || minute > 59 || second > 59) return undefined;
  const fraction = Number(`0${groups['fraction'] ?? ''}`);
  const instant = Date.UTC(year, month - 1, day, hour, minute, second) + Math.round(fraction * 1000);
  return { start: instant, end: instant };
}

/** Returns the span from the first day up to the second. */
function toSpan(year: number, month: number, day: number, endYear: number, endMonth: number, endDay: number): WhenSpan {
  return { start: Date.UTC(year, month - 1, day), end: Date.UTC(endYear, endMonth - 1, endDay) };
}

// endregion | Helpers
