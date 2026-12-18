const PAGE_PATH_SEGMENTS: ReadonlyMap<string, Readonly<Record<RepositoryPage, string>>> = new Map([
  ['bitbucket.org', { branch: 'branch', commit: 'commits' }],
  ['github.com', { branch: 'tree', commit: 'commit' }],
]);

/**
 * Builds the base to which a commit's full SHA or an encoded branch name is appended to form the URL of its page, from
 * the browsable URL of its repository, such as the output of `normalizeRemoteUrl`, choosing the path form by the host.
 * Matches `github.com` and `bitbucket.org` exactly, ignoring case and port, and reports any other host, a GitHub
 * Enterprise host included, so that the caller can name it.
 */
export function buildPageUrlBase(repositoryUrl: string, page: RepositoryPage): PageUrlBaseResult {
  const host = new URL(repositoryUrl).hostname.toLowerCase();
  const segments = PAGE_PATH_SEGMENTS.get(host);
  if (segments === undefined) return { ok: false, host };

  return { ok: true, base: `${repositoryUrl}/${segments[page]}/` };
}

/** The outcome of building a page URL base. */
export type PageUrlBaseResult =
  { readonly ok: true; readonly base: string } | { readonly ok: false; readonly host: string };

/** A page of a repository that has a URL of its own. */
export type RepositoryPage = 'branch' | 'commit';
