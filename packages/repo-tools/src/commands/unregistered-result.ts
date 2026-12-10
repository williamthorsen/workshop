/** Returns the exit status of an `unregistered` run: 1 when it found any gap, stale exemption, or unlisted owner. */
export function deriveUnregisteredStatus(result: UnregisteredResult): number {
  const hasFindings = result.unregistered.length > 0 || result.staleExemptions.length > 0 || result.failures.length > 0;
  return hasFindings ? 1 : 0;
}

/** An exemption that no longer keeps a repo out of the report: why it is stale, and the reason that it states. */
export interface StaleExemption {
  /**
   * `archived`: GitHub lists the repo as archived. `not-found`: GitHub does not list the repo for its owner.
   * `registered`: an entry's `repo` names it. `unowned`: no entry names a repo of its owner, so its owner is not listed.
   */
  problem: 'archived' | 'not-found' | 'registered' | 'unowned';
  reason: string;
  repo: string;
}

/** What an `unregistered` run found, each list sorted. Its JSON form is the output of `unregistered --json`. */
export interface UnregisteredResult {
  /** The owners whose repos could not be listed, and why. */
  failures: { owner: string; reason: string }[];
  staleExemptions: StaleExemption[];
  /** The `owner/name` path of each unarchived repo that no entry names and no exemption covers. */
  unregistered: string[];
}
