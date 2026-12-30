/** A Gmail API request that answered with a status other than 2xx, or with a body that the client cannot read. */
export class GmailApiError extends Error {
  override readonly name = 'GmailApiError';

  constructor(
    readonly endpoint: GmailEndpoint,
    /** The HTTP status, or `undefined` when the request answered 2xx with a body that the client cannot read. */
    readonly status: number | undefined,
    detail: string,
  ) {
    super(`Gmail ${endpoint}${status === undefined ? '' : ` answered ${status}`}: ${detail}`);
  }
}

/** The Gmail API endpoints that the client calls. */
export type GmailEndpoint = 'history' | 'labels' | 'messages.get' | 'messages.list' | 'profile';
