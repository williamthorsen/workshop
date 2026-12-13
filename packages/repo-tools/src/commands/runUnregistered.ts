import { serializeReadout } from '@williamthorsen/readout';

import { compareWithGitHub } from '../unregistered/compare-with-github.ts';
import type { StaleExemption, UnregisteredResult } from '../unregistered/unregistered-result.ts';
import { PROG, readRunRegistry, reportFailure, type VerbRun } from './verb-run.ts';

/**
 * Runs `unregistered`: lists each unarchived GitHub repo of the registry's owners that no entry names and no exemption
 * covers, and reports each stale entry, each stale exemption, and each owner that cannot be listed on stderr.
 */
export function runUnregistered(run: VerbRun, isJson: boolean): number {
  const registry = readRunRegistry(run);
  if (typeof registry === 'string') return reportFailure(run, registry);
  const result = compareWithGitHub(registry, run.listOwnerRepos);
  for (const { owner, reason } of result.failures) run.stderr(`${PROG}: cannot list the repos of ${owner}: ${reason}`);
  for (const { name, repo } of result.staleEntries) {
    const subject = name === undefined ? 'an entry' : `entry ${name}`;
    run.stderr(`${PROG}: ${subject} names ${repo}, which ${NOT_FOUND_MESSAGE}`);
  }
  for (const { problem, repo } of result.staleExemptions)
    run.stderr(`${PROG}: exempt ${repo} ${STALE_MESSAGES[problem]}`);
  if (isJson) run.stdout(serializeReadout({ data: result, sensitive: [] }));
  else for (const repo of result.unregistered) run.stdout(repo);
  return deriveUnregisteredStatus(result);
}

// region | Helpers

/**
 * Returns the exit status of an `unregistered` run: 1 when it found any gap, stale entry, stale exemption, or unlisted
 * owner.
 */
function deriveUnregisteredStatus(result: UnregisteredResult): number {
  const hasFindings =
    result.unregistered.length > 0 ||
    result.staleEntries.length > 0 ||
    result.staleExemptions.length > 0 ||
    result.failures.length > 0;
  return hasFindings ? 1 : 0;
}

/** The report of a repo that its owner's listing lacks, which `gh` cannot tell from one that it cannot see. */
const NOT_FOUND_MESSAGE = 'does not exist on GitHub or is not visible to gh';

/** The text that follows `exempt <repo>` in the report of each kind of stale exemption. */
const STALE_MESSAGES: Readonly<Record<StaleExemption['problem'], string>> = {
  archived: 'is archived',
  'not-found': NOT_FOUND_MESSAGE,
  registered: 'is registered',
  unowned: 'belongs to an owner that no entry names',
};

// endregion | Helpers
