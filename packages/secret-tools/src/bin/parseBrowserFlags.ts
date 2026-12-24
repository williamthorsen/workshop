import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

/** How long each wait in a browser page takes at most when `--timeout` is omitted. */
export const DEFAULT_TIMEOUT_SECONDS = 10;

/** Returns the endpoint when it is an absolute `http` or `https` URL. */
export function parseEndpoint(value: string): string {
  const protocol = URL.canParse(value) ? new URL(value).protocol : undefined;
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new UsageError(
      `--endpoint accepts the browser's DevTools URL, such as http://127.0.0.1:9222, not "${value}".`,
    );
  }

  return value;
}

/** Returns the seconds that `--timeout` names, which must be a positive number. */
export function parseTimeout(value: string | undefined): number {
  if (value === undefined) return DEFAULT_TIMEOUT_SECONDS;

  const seconds = Number(value);
  if (value.trim() === '' || !Number.isFinite(seconds) || seconds <= 0) {
    throw new UsageError(`--timeout accepts a positive number of seconds, such as 10, not "${value}".`);
  }

  return seconds;
}

/** Returns the value of a required option, refusing an absent or empty one. */
export function requireOption(option: string, value: string | undefined): string {
  if (value === undefined || value.trim() === '') throw new UsageError(`${option} is required.`);

  return value;
}
