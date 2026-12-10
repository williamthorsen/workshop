import { serializeReadout } from '@williamthorsen/readout';

import type { GitHubOwnerLister, OwnerRepo } from '../github/github-repo.ts';
import type { Registry } from '../registry/registry.ts';
import { deriveUnregisteredStatus, type StaleExemption, type UnregisteredResult } from './unregistered-result.ts';
import { PROG, readRunRegistry, reportFailure, type VerbRun } from './verb-run.ts';

/**
 * Runs `unregistered`: lists each unarchived GitHub repo of the registry's owners that no entry names and no exemption
 * covers, and reports each stale exemption and each owner that cannot be listed on stderr.
 */
export function runUnregistered(run: VerbRun, isJson: boolean): number {
  const registry = readRunRegistry(run);
  if (typeof registry === 'string') return reportFailure(run, registry);
  const result = compareWithGitHub(registry, run.listOwnerRepos);
  for (const { owner, reason } of result.failures) run.stderr(`${PROG}: cannot list the repos of ${owner}: ${reason}`);
  for (const { problem, repo } of result.staleExemptions)
    run.stderr(`${PROG}: exempt ${repo} ${STALE_MESSAGES[problem]}`);
  if (isJson) run.stdout(serializeReadout({ data: result, sensitive: [] }));
  else for (const repo of result.unregistered) run.stdout(repo);
  return deriveUnregisteredStatus(result);
}

// region | Helpers

/**
 * Returns why an exemption is stale, checking in the order `unowned`, `registered`, `not-found`, `archived`, or
 * `undefined` when it is current or its owner could not be listed. The maps and the set are keyed by lowercased owner
 * or `owner/name` path.
 */
function classifyExemption(
  repo: string,
  owners: ReadonlyMap<string, string>,
  registered: ReadonlySet<string>,
  listings: ReadonlyMap<string, ReadonlyMap<string, OwnerRepo>>,
): StaleExemption['problem'] | undefined {
  const repoKey = repo.toLowerCase();
  const ownerKey = readOwner(repo).toLowerCase();
  if (!owners.has(ownerKey)) return 'unowned';
  if (registered.has(repoKey)) return 'registered';
  const listing = listings.get(ownerKey);
  if (listing === undefined) return undefined;
  const listed = listing.get(repoKey);
  if (listed === undefined) return 'not-found';
  return listed.isArchived ? 'archived' : undefined;
}

/** Orders two strings for the report. */
function compareText(left: string, right: string): number {
  return left.localeCompare(right);
}

/**
 * Lists the repos of each owner that an entry's `repo` names, once per owner regardless of case, and compares them with
 * the entries and the exemptions, regardless of case.
 */
function compareWithGitHub(registry: Registry, listOwnerRepos: GitHubOwnerLister): UnregisteredResult {
  const registered = new Set<string>();
  const owners = new Map<string, string>();
  for (const { repo } of registry.entries) {
    if (repo === undefined) continue;
    registered.add(repo.toLowerCase());
    const owner = readOwner(repo);
    if (!owners.has(owner.toLowerCase())) owners.set(owner.toLowerCase(), owner);
  }
  const exempted = new Set(registry.exempt.map(({ repo }) => repo.toLowerCase()));

  const listings = new Map<string, Map<string, OwnerRepo>>();
  const result: UnregisteredResult = { failures: [], staleExemptions: [], unregistered: [] };
  const sortedOwners = [...owners].toSorted(([left], [right]) => compareText(left, right));
  for (const [key, owner] of sortedOwners) {
    const listing = listOwnerRepos(owner);
    if (typeof listing === 'string') {
      result.failures.push({ owner, reason: listing });
      continue;
    }
    listings.set(key, new Map(listing.map((listed) => [listed.repo.toLowerCase(), listed])));
    for (const { isArchived, repo } of listing) {
      const repoKey = repo.toLowerCase();
      if (!isArchived && !registered.has(repoKey) && !exempted.has(repoKey)) result.unregistered.push(repo);
    }
  }
  result.unregistered.sort(compareText);

  for (const { reason, repo } of registry.exempt) {
    const problem = classifyExemption(repo, owners, registered, listings);
    if (problem !== undefined) result.staleExemptions.push({ problem, reason, repo });
  }
  return result;
}

/** Returns the owner segment of an `owner/name` path. */
function readOwner(repo: string): string {
  return repo.split('/', 1)[0] ?? repo;
}

/** The text that follows `exempt <repo>` in the report of each kind of stale exemption. */
const STALE_MESSAGES: Readonly<Record<StaleExemption['problem'], string>> = {
  archived: 'is archived',
  'not-found': 'does not exist on GitHub or is not visible to gh',
  registered: 'is registered',
  unowned: 'belongs to an owner that no entry names',
};

// endregion | Helpers
