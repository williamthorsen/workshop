import type { SecretListEntry, SecretListResult } from '../bin/listSecrets.ts';

/**
 * Builds the notice that names each secret due a warning, soonest expiry first, or returns `undefined` when none
 * is due.
 */
export function buildExpiryNotice(entries: readonly SecretListEntry[]): ExpiryNotice | undefined {
  if (entries.length === 0) return undefined;

  const count = entries.length;
  const title =
    count === 1 ? `${NOTICE_PREFIX}: 1 secret expires soon` : `${NOTICE_PREFIX}: ${count} secrets expire soon`;
  const body = entries.map(({ address, daysLeft }) => `${address} (${describeDaysLeft(daysLeft)})`).join(', ');

  return { body, title };
}

/** Builds the notice that reports a check that could not complete, with the command that diagnoses it. */
export function buildFailureNotice(message: string): ExpiryNotice {
  return { body: `${message} Run thor-secret expiry-check status.`, title: `${NOTICE_PREFIX}: expiry check failed` };
}

/** A macOS notification's title and body. */
export interface ExpiryNotice {
  readonly body: string;
  readonly title: string;
}

/**
 * Keeps the secrets due a warning today: those whose days left equal the lead time, 7, or 1, and those with no days
 * left. A threshold above the lead time is dropped, so that a secret is never warned about before the lead time.
 */
export function selectDueSecrets(result: SecretListResult, leadDays: number): SecretListEntry[] {
  const thresholds = new Set([leadDays, ...FIXED_THRESHOLDS.filter((threshold) => threshold <= leadDays)]);

  return result.secrets.filter(({ daysLeft }) => daysLeft !== null && (daysLeft <= 0 || thresholds.has(daysLeft)));
}

// region | Helpers

/** Describes the days left of a due secret: a count, `today` on its expiry date, or `expired` after it. */
function describeDaysLeft(daysLeft: number | null): string {
  if (daysLeft === null || daysLeft < 0) return 'expired';
  return daysLeft === 0 ? 'today' : `${daysLeft}d`;
}

/** The days left, besides the lead time, on which a secret is due a warning. */
const FIXED_THRESHOLDS: readonly number[] = [7, 1];

const NOTICE_PREFIX = 'thor-secret';

// endregion | Helpers
