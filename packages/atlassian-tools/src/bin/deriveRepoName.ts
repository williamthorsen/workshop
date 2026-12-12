/**
 * Derives a repo's name from its remote URL: the last path segment, without a trailing slash or `.git`. Returns
 * `undefined` when the URL does not have a path segment.
 *
 * @internal
 */
export function deriveRepoName(url: string): string | undefined {
  const segment = url
    .replace(/\/+$/, '')
    .split(/[/:]/)
    .at(-1)
    ?.replace(/\.git$/, '');

  return segment === undefined || segment === '' ? undefined : segment;
}
