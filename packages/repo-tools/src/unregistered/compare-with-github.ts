import type { GitHubOwnerLister, OwnerRepo } from '../github/github-repo.ts';
import type { RegistryContents } from '../registry/load-registry.ts';
import type { StaleExemption, UnregisteredResult } from './unregistered-result.ts';

/**
 * Lists the repos of each owner that an entry's `repo` names, once per owner regardless of case, and reports each
 * unarchived repo that no entry names and no exemption covers, each entry whose repo its owner's listing lacks, each
 * stale exemption, and each owner that cannot be listed, comparing repos regardless of case.
 */
export function compareWithGitHub(registry: RegistryContents, listOwnerRepos: GitHubOwnerLister): UnregisteredResult {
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
  const result: UnregisteredResult = { failures: [], staleEntries: [], staleExemptions: [], unregistered: [] };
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

  for (const { name, repo } of registry.entries) {
    if (repo === undefined) continue;
    const listing = listings.get(readOwner(repo).toLowerCase());
    if (listing !== undefined && !listing.has(repo.toLowerCase())) result.staleEntries.push({ name, repo });
  }
  result.staleEntries.sort(
    (left, right) => compareText(left.repo, right.repo) || compareText(left.name ?? '', right.name ?? ''),
  );

  for (const { reason, repo } of registry.exempt) {
    const problem = classifyExemption(repo, owners, registered, listings);
    if (problem !== undefined) result.staleExemptions.push({ problem, reason, repo });
  }
  return result;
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

/** Returns the owner segment of an `owner/name` path. */
function readOwner(repo: string): string {
  return repo.split('/', 1)[0] ?? repo;
}

// endregion | Helpers
