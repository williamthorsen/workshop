/**
 * One time at which launchd starts the agent, matched field by field against the clock. A field left out matches every
 * value, so `{}` matches every minute. Each field takes an integer in the range that `CALENDAR_FIELDS` declares, as
 * `launchd.plist(5)` states for `StartCalendarInterval`; `weekday` 0 and 7 are both Sunday.
 */
export interface AgentCalendarTime {
  day?: number;
  hour?: number;
  minute?: number;
  month?: number;
  weekday?: number;
}

/** A calendar field, the launchd key that renders it, and its inclusive range. */
interface CalendarField {
  field: keyof AgentCalendarTime;
  key: string;
  max: number;
  min: number;
}

/** The calendar fields in the order of their launchd keys, which is the order in which the plist lists them. */
export const CALENDAR_FIELDS: readonly CalendarField[] = [
  { field: 'day', key: 'Day', max: 31, min: 1 },
  { field: 'hour', key: 'Hour', max: 23, min: 0 },
  { field: 'minute', key: 'Minute', max: 59, min: 0 },
  { field: 'month', key: 'Month', max: 12, min: 1 },
  { field: 'weekday', key: 'Weekday', max: 7, min: 0 },
];

/** Returns the calendar trigger's times as a list, whether it names one time or several. */
export function listCalendarTimes(
  times: AgentCalendarTime | readonly AgentCalendarTime[],
): readonly AgentCalendarTime[] {
  return isTimeList(times) ? times : [times];
}

// region | Helpers

/** Tells a list of times from a single time, which `Array.isArray` does not narrow for a readonly array. */
function isTimeList(times: AgentCalendarTime | readonly AgentCalendarTime[]): times is readonly AgentCalendarTime[] {
  return Array.isArray(times);
}

// endregion | Helpers
