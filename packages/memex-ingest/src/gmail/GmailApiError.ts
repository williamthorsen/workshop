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
