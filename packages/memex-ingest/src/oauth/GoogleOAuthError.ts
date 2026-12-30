/** A step of Google's OAuth flow that failed: a redirect that carries an error or arrives late, or a refused exchange. */
export class GoogleOAuthError extends Error {
  override readonly name = 'GoogleOAuthError';

  constructor(
    /** Google's error code, such as `access_denied` or `invalid_grant`, when Google gave one. */
    readonly code: string | undefined,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}
