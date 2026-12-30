const UNIT_MILLISECONDS = { m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

/** Returns the milliseconds of a duration written as a positive integer and `m`, `h`, or `d`, or `undefined`. */
export function parseDuration(text: string): number | undefined {
  const match = /^([1-9]\d*)([mhd])$/.exec(text);
  const [, count, unit] = match ?? [];
  if (count === undefined || (unit !== 'm' && unit !== 'h' && unit !== 'd')) return undefined;
  return Number(count) * UNIT_MILLISECONDS[unit];
}
