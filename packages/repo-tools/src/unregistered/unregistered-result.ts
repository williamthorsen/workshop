/** A registry entry whose `repo` its owner's GitHub listing does not contain, as after a rename or a deletion. */
export interface StaleEntry {
  /** The entry's `name`, absent when the entry does not declare one. */
  name: string | undefined;
  repo: string;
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

/** What a comparison with GitHub found, each list sorted. Its JSON form is the output of `unregistered --json`. */
export interface UnregisteredResult {
  /** The owners whose repos could not be listed, and why. */
  failures: { owner: string; reason: string }[];
  /** The entries whose `repo` is not in its owner's listing; an owner that could not be listed contributes none. */
  staleEntries: StaleEntry[];
  staleExemptions: StaleExemption[];
  /** The `owner/name` path of each unarchived repo that no entry names and no exemption covers. */
  unregistered: string[];
}
