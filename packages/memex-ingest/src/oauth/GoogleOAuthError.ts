/** A failed step of Google's OAuth flow: a redirect with an error or none in time, or a failed token request. */
export class GoogleOAuthError extends Error {
  override readonly name = 'GoogleOAuthError';

  /** The HTTP status with which the token endpoint refused a request, when it answered with one. */
  readonly status: number | undefined;

  constructor(
    /** Google's error code, such as `access_denied` or `invalid_grant`, when Google gave one. */
    readonly code: string | undefined,
    message: string,
    options?: ErrorOptions & { readonly status?: number },
  ) {
    super(message, options);
    this.status = options?.status;
  }
}
