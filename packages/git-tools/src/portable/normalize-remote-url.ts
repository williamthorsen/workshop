const SSH_SCHEMES = new Set(['git', 'git+ssh', 'ssh', 'ssh+git']);

const WEB_SCHEMES = new Set(['http', 'https']);

/**
 * Converts a git remote URL to the browsable `https://<host>/<path>` of the repository, or returns `undefined` when the
 * URL is not a network URL, such as a local path or a `file://` URL. Drops the userinfo, a trailing slash, and a
 * trailing `.git`; converts the `ssh://`, `git://`, and scp-like (`git@host:owner/repo.git`) forms to `https`, dropping
 * their port; and keeps the scheme and the port of an `http` or `https` URL.
 */
export function normalizeRemoteUrl(url: string): string | undefined {
  const trimmed = url.trim();
  const schemeMatch = /^([a-z][\d+.a-z-]*):\/\//i.exec(trimmed);

  if (schemeMatch === null) return normalizeScpLike(trimmed);

  const scheme = (schemeMatch[1] ?? '').toLowerCase();
  const rest = trimmed.slice(schemeMatch[0].length);

  if (WEB_SCHEMES.has(scheme)) return normalizeHierarchical(scheme, rest, { keepPort: true });
  if (SSH_SCHEMES.has(scheme)) return normalizeHierarchical('https', rest, { keepPort: false });

  return undefined;
}

// region | Helpers

/** Joins a host and a raw path into the browsable URL, or returns `undefined` when either is empty. */
function buildUrl(scheme: string, host: string, rawPath: string): string | undefined {
  const path = normalizePath(rawPath);
  if (host === '' || path === '') return undefined;

  return `${scheme}://${host}/${path}`;
}

/** Parses `[userinfo@]host[:port]/path` after the scheme, cutting any query string or fragment. */
function normalizeHierarchical(scheme: string, rest: string, { keepPort }: { keepPort: boolean }): string | undefined {
  const withoutSuffix = rest.replace(/[#?].*$/s, '');
  const slashIndex = withoutSuffix.indexOf('/');
  const authority = slashIndex === -1 ? withoutSuffix : withoutSuffix.slice(0, slashIndex);
  const rawPath = slashIndex === -1 ? '' : withoutSuffix.slice(slashIndex);

  const hostAndPort = authority.slice(authority.lastIndexOf('@') + 1);
  const { host, port } = splitHostAndPort(hostAndPort);

  return buildUrl(scheme, keepPort && port !== '' ? `${host}:${port}` : host, rawPath);
}

/** Removes leading slashes, then one trailing slash, then a trailing `.git`. */
function normalizePath(rawPath: string): string {
  return rawPath
    .replace(/^\/+/, '')
    .replace(/\/$/, '')
    .replace(/\.git$/, '');
}

/**
 * Parses git's scp-like form, `[user@]host:path`, which applies when a colon comes before any slash. Every other
 * string without a scheme is a local path.
 */
function normalizeScpLike(url: string): string | undefined {
  const match = /^(?:[^/@]*@)?(\[[^\]]*\]|[^/:[\]]+):(.*)$/s.exec(url);
  if (match === null) return undefined;

  return buildUrl('https', match[1] ?? '', match[2] ?? '');
}

/** Splits a port from a host, treating a bracketed IPv6 address as one unit. */
function splitHostAndPort(hostAndPort: string): { host: string; port: string } {
  const match = /^(\[[^\]]*\]|[^:]*)(?::(\d*))?$/.exec(hostAndPort);
  if (match === null) return { host: '', port: '' };

  return { host: match[1] ?? '', port: match[2] ?? '' };
}

// endregion | Helpers
