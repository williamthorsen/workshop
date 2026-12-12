import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

/**
 * Refuses a repo name that is empty or contains whitespace or a comma.
 *
 * @internal
 */
export function assertRepoName(repo: string): void {
  if (repo === '' || /[\s,]/.test(repo)) {
    throw new UsageError(
      `Invalid repo name: ${JSON.stringify(repo)}. A repo name is non-empty and contains no whitespace or commas.`,
    );
  }
}
