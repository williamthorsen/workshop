/**
 * Encodes a branch name for the path of a URL, percent-encoding each `/`-separated segment and keeping each `/` as
 * written, which is the form that GitHub and Bitbucket use in their own branch links.
 */
export function encodeBranchPath(name: string): string {
  return name.split('/').map(encodeURIComponent).join('/');
}
