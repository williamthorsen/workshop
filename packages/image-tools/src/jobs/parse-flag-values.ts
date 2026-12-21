/** An image size in pixels. */
export interface Size {
  readonly height: number;
  readonly width: number;
}

/** The largest seed that mflux accepts, which is also the upper bound of a drawn seed. */
export const MAX_SEED = 2 ** 32 - 1;

/** The multiple of which each side of an image must be, as Qwen-Image 2.1's latents require. */
export const SIZE_STEP = 32;

/**
 * Parses a duration of whole seconds, minutes, hours, or days, such as `7d`, into milliseconds, throwing a message
 * that names the accepted form.
 */
export function parseDuration(raw: string): number {
  const [, count, unit] = /^([1-9]\d*)([smhd])$/.exec(raw) ?? [];
  const unitMilliseconds = unit === undefined ? undefined : UNIT_MILLISECONDS[unit];
  if (count === undefined || unitMilliseconds === undefined) {
    throw new Error(`a duration is a whole number and s, m, h, or d, such as 7d, not ${raw}`);
  }
  return Number(count) * unitMilliseconds;
}

/** Parses a `--seed` value, throwing a message that names the accepted range. */
export function parseSeed(raw: string): number {
  const seed = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(seed) || seed > MAX_SEED) {
    throw new Error(`a seed is an integer from 0 to ${MAX_SEED}, not ${raw}`);
  }
  return seed;
}

/** Parses a `--size` value written as `WIDTHxHEIGHT`, throwing a message that names the accepted form. */
export function parseSize(raw: string): Size {
  const [, width, height] = (/^(\d+)x(\d+)$/.exec(raw) ?? []).map(Number);
  if (
    width === undefined ||
    height === undefined ||
    [width, height].some((side) => side === 0 || side % SIZE_STEP !== 0)
  ) {
    throw new Error(`a size is WIDTHxHEIGHT in positive multiples of ${SIZE_STEP}, such as 1024x768, not ${raw}`);
  }
  return { height, width };
}

// region | Helpers

/** The length in milliseconds of each unit that a duration may name. */
const UNIT_MILLISECONDS: Readonly<Record<string, number>> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };

// endregion | Helpers
