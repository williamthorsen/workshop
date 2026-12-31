/**
 * A mailbox whose stored credential is missing or unusable, or whose refresh token Google refused. Authorizing the
 * mailbox again with `memex-ingest auth gmail` fixes either, so the message names that command.
 */
export class GmailCredentialError extends Error {
  override readonly name = 'GmailCredentialError';

  constructor(
    readonly account: string,
    reason: string,
    options?: ErrorOptions,
  ) {
    super(`${reason}; run memex-ingest auth gmail ${account}`, options);
  }
}
