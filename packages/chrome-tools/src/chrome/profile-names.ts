import { toKebabCase } from '../portable/to-kebab-case.ts';

/**
 * Returns the profile name derived from a repository and a branch, the two kebab-cased into a single path segment.
 *
 * Characters that a profile directory may not contain are dropped rather than left to fail the name check, which would
 * report a name never typed by the user.
 */
export function composeProfileName(repo: string, branch: string): string {
  return toKebabCase(`${repo}-${branch}`).replaceAll(/[^a-z0-9._-]/g, '');
}
