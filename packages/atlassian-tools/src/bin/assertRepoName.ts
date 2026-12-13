import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

/**
 * Refuses a repo name that is empty or contains whitespace or a comma.
 *
 * @internal
 */
export function assertRepoName(repo: string): void {
  if (!isRepoName(repo)) {
    throw new UsageError(
      `Invalid repo name: ${JSON.stringify(repo)}. A repo name is non-empty and contains no whitespace or commas.`,
    );
  }
}

/**
 * Reports whether a string is a repo name: non-empty, without whitespace or a comma.
 *
 * @internal
 */
export function isRepoName(repo: string): boolean {
  return repo !== '' && !/[\s,]/.test(repo);
}
