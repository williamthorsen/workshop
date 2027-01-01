/** A Gmail API request that answered with a status other than 2xx, or with a body that the client cannot read. */
export class GmailApiError extends Error {
  override readonly name = 'GmailApiError';

  constructor(
    readonly endpoint: GmailEndpoint,
    /** The HTTP status, or `undefined` when the request answered 2xx with a body that the client cannot read. */
    readonly status: number | undefined,
    detail: string,
    /** The reason that Gmail's error body states in `error.errors[0].reason`, such as `rateLimitExceeded`. */
    readonly reason?: string,
  ) {
    const answered = status === undefined ? '' : ` answered ${status}`;
    super(`Gmail ${endpoint}${answered}${reason === undefined ? '' : ` (${reason})`}: ${detail}`);
  }
}

/** The Gmail API endpoints that the client calls. */
export type GmailEndpoint = 'history' | 'labels' | 'messages.get' | 'messages.list' | 'profile';

/** Reports whether an error is Gmail refusing a request for a quota: a 429, or a 403 for a rate or daily limit. */
export function isQuotaRefusal(error: unknown): boolean {
  if (!(error instanceof GmailApiError)) return false;
  if (error.status === 429) return true;
  return error.status === 403 && error.reason !== undefined && QUOTA_REASONS.has(error.reason);
}

/** The 403 reasons by which Gmail refuses a request for its per-minute rate limits, which a retry can outlast. */
export const RATE_LIMIT_REASONS: ReadonlySet<string> = new Set(['rateLimitExceeded', 'userRateLimitExceeded']);

// region | Helpers

/** The 403 reasons by which Gmail refuses a request for a quota: the per-minute rate limits, or the daily limit. */
const QUOTA_REASONS: ReadonlySet<string> = new Set([...RATE_LIMIT_REASONS, 'dailyLimitExceeded']);

// endregion | Helpers
