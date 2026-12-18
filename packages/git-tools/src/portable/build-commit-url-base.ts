const COMMIT_PATH_SEGMENTS: ReadonlyMap<string, string> = new Map([
  ['bitbucket.org', 'commits'],
  ['github.com', 'commit'],
]);

/**
 * Builds the base to which a commit's full SHA is appended to form the URL of the commit's page, from the browsable
 * URL of its repository, such as the output of `normalizeRemoteUrl`, choosing the path form by the host. Matches
 * `github.com` and `bitbucket.org` exactly, ignoring case and port, and reports any other host, a GitHub Enterprise
 * host included, so that the caller can name it.
 */
export function buildCommitUrlBase(repositoryUrl: string): CommitUrlBaseResult {
  const host = new URL(repositoryUrl).hostname.toLowerCase();
  const segment = COMMIT_PATH_SEGMENTS.get(host);
  if (segment === undefined) return { ok: false, host };

  return { ok: true, base: `${repositoryUrl}/${segment}/` };
}

/** The outcome of building a commit URL base. */
export type CommitUrlBaseResult =
  { readonly ok: true; readonly base: string } | { readonly ok: false; readonly host: string };
