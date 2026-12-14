/**
 * Composes the URLs that a Jira URL field may hold for a repo from one of its remote URLs: the https form, with and
 * without `.git`. The scheme becomes `https`, userinfo and a port are dropped, the host is lowercased, and a
 * trailing slash is stripped. Returns an empty list for a remote without a host, such as a local path.
 *
 * @internal
 */
export function composeRepoUrls(remoteUrl: string): string[] {
  const location = readRemoteLocation(remoteUrl.trim());
  if (location === undefined) return [];

  const repoPath = location.path.replace(/\/+$/, '').replace(/^\/+/, '');
  const bare = repoPath.replace(/\.git$/, '');
  if (bare === '') return [];

  const base = `https://${location.host.toLowerCase()}/${bare}`;

  return [base, `${base}.git`];
}

// region | Helpers

/** Reads the host and path of a URL-style or scp-style remote, or `undefined` when it does not name a host. */
function readRemoteLocation(remoteUrl: string): { readonly host: string; readonly path: string } | undefined {
  const urlStyle = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^/:]+)(?::\d*)?(\/.*)?$/i.exec(remoteUrl);
  if (urlStyle !== null) return { host: urlStyle[1] ?? '', path: urlStyle[2] ?? '' };

  const scpStyle = /^(?:[^@/]*@)?([^/:]+):(?!\/)(.+)$/.exec(remoteUrl);
  if (scpStyle !== null) return { host: scpStyle[1] ?? '', path: scpStyle[2] ?? '' };

  return undefined;
}

// endregion | Helpers
