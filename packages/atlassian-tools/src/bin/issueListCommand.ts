import {
  findCustomFieldOperators,
  type IssueSummary,
  type JiraRequest,
  listIssueSummaries,
} from '@williamthorsen/toolbelt.atlassian/candidate';
import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { assertRepoName } from './assertRepoName.ts';
import { composeIssueListJql, ISSUE_STATES, type RepoFieldMatch } from './composeIssueListJql.ts';
import { composeRepoUrls } from './composeRepoUrls.ts';
import { createSubcommandRequest, CREDENTIAL_OPTIONS } from './createSubcommandRequest.ts';
import { type LoadedProjectSpec, loadProjectSpec } from './loadProjectSpec.ts';
import { renderIssueList } from './renderIssueList.ts';
import { describeError, EXIT_OK, reportFailures } from './reportFailures.ts';
import { type RepoSources, resolveWorkItemRepos } from './resolveWorkItemRepos.ts';
import { resolveWorkingRepo, type WorkingRepoResolution } from './resolveWorkingRepo.ts';
import type { RunEffects } from './RunEffects.ts';
import { readLedger, type WorkItemLedger, writeLedger } from './work-item-ledger.ts';
import { buildWorktreeIndex, expandHome, type WorktreeIndex } from './worktree-repos.ts';

const ALL_REPOS = 'all';

const DEFAULT_LIMIT = 20;

const { defineCommand } = createCli<RunEffects>();

/**
 * The `issue list` command: It resolves the project and the credential, searches the project's work items, and
 * prints one line for each.
 *
 * @internal
 */
export const issueListCommand: Command<RunEffects> = defineCommand({
  summary: "List a project's work items, newest first",
  description: "List a Jira project's work items, newest first, with each one's parent, open blockers, repos, and age.",
  epilog: `A key followed by ☂ marks a work item that has children. A summary longer than 60 characters is cut to end in …,
and an empty cell reads -. BLOCKERS lists the work items that block each one and are outside the Done status
category. REPOS lists each work item's repos, from the first of these sources that names any: the local ledger that
\`thor-jira repo set\` writes; the custom field that the spec's \`repoFieldId\` names; the local worktrees of the
repos that \`thor-repo list\` reports, whose checked-out branch encodes the work item's key. Repos found in the field
or the worktrees are recorded in the ledger, and a note on stderr counts them; when the ledger cannot be written, the
note says so and why, and the listing still exits 0. When \`thor-repo\` cannot list the registry, the worktrees are
skipped, with a note on stderr. Each of PARENT, BLOCKERS, and REPOS is absent when none of the listed work items has a
value for it. UPDATED reads as an approximate age, such as ~2d ago, in minutes, hours, days, 30-day months, or years.

\`open\` lists the work items outside the Done status category, \`closed\` those in it, and \`all\` both.

--repo lists only the work items whose repos include that repo, and \`--repo all\` lists every work item, so \`all\`
cannot name a repo. The repo field may hold repo names or repo URLs (https or SSH, with or without \`.git\`), and a
URL reads as its last path segment, as for \`origin\`. The search selects the work items for which the ledger records
the repo, those that the ledger lacks and the repo's worktrees encode, and those whose repo field matches the repo:
through \`~\` on its name when Jira reports that the field supports \`~\`, and else, when the field supports \`=\`,
through \`in\` or \`=\` on the https URLs of the repo's \`origin\`, read in the working directory when its repo is
that repo and in each registered clone of that name. A field that supports neither, that Jira does not list for the
account, or for whose repo no URL is known is not searched, with a note on stderr that names which. A work item that
the search selects but whose repos do not include the repo is not listed, so a listing can hold fewer work items than
--limit. Without the flag, the repo is the working directory's repo, and a note on stderr names it: the name of the
entry of \`thor-repo list\` whose path is the main worktree of the working directory's clone, so a linked worktree
resolves like its main clone; else the last path segment of the \`origin\` remote's URL, without \`.git\`. Outside a
repo, or in an unregistered one without \`origin\`, every work item is listed. Jira refuses the search when the ledger
records the repo for a work item that no longer exists, or a worktree's branch encodes such a work item, and its
message names the key.

The spec is optional here. When the upward search finds no \`jira-project-spec.json\`, the project, site, and
email come from the flags and the environment alone.

Resolution orders, each stopping at the first source that supplies a value:
  project  --project, then the spec's \`projectKey\`
  site     --site, then JIRA_SITE, then the spec's \`site\`
  email    --email, then JIRA_EMAIL, then the spec's \`email\`
  token    --token-stdin, then JIRA_API_TOKEN, then --token-command, then the macOS keychain`,
  flags: {
    ...CREDENTIAL_OPTIONS,
    limit: {
      type: 'string',
      description: 'Maximum number of work items to list',
      short: 'L',
      valueHint: 'n',
      parse: parseLimit,
      default: DEFAULT_LIMIT,
    },
    project: { type: 'string', description: "Project key, rather than the spec's `projectKey`", valueHint: 'key' },
    repo: {
      type: 'string',
      description: "Repo whose work items to list, or `all`; defaults to the working directory's repo",
      valueHint: 'name',
      parse: parseRepo,
    },
    state: { type: 'string', description: 'Which work items to list', choices: ISSUE_STATES, default: 'open' },
  },
  run: ({ context, flags, stderr }) =>
    reportFailures(stderr, async () => {
      const effects = shareRegistryListing(context);
      const loaded = loadProjectSpec(effects, flags.spec);
      const projectKey = selectProjectKey(flags.project, loaded, effects.cwd());
      const ledger = readLedger(effects);
      const repoFieldId = loaded?.spec.repoFieldId;
      const readWorktreeIndex = createWorktreeIndexReader(effects, projectKey);

      const readWorkingRepo = createWorkingRepoReader(effects);
      const flagRepo = flags.repo ?? readWorkingRepo().repo?.name;
      if (flags.repo === undefined && flagRepo !== undefined) {
        effects.writeError(`Listing the work items of ${flagRepo}; pass --repo all to list every one.\n`);
      }
      const repo = flagRepo === ALL_REPOS ? undefined : flagRepo;
      const keys = repo === undefined ? [] : selectRepoKeys(ledger, readWorktreeIndex, projectKey, repo);
      if (repo !== undefined && keys.length === 0 && repoFieldId === undefined) return EXIT_OK;

      const request = await createSubcommandRequest(effects, flags, loaded?.spec);
      const field =
        repo === undefined || repoFieldId === undefined
          ? undefined
          : await selectFieldMatch(effects, request, repoFieldId, repo, () =>
              collectRepoUrls(effects, repo, readWorkingRepo()),
            );
      if (repo !== undefined && keys.length === 0 && field === undefined) return EXIT_OK;

      const jql = composeIssueListJql({
        projectKey,
        repo: repo === undefined ? undefined : { field, keys },
        state: flags.state,
      });
      const customFields = repoFieldId === undefined ? [] : [repoFieldId];
      const summaries = await listIssueSummaries(request, { customFields, jql, limit: flags.limit });

      reportListing(effects, summaries, { ledger, readWorktreeIndex, repo, repoFieldId });

      return EXIT_OK;
    }),
});

// region | Helpers

/**
 * Collects the URLs that a URL field may hold for the repo, from the working directory's `origin` when the working
 * directory's repo is that repo, then from the `origin` of each registered clone of that name.
 */
function collectRepoUrls(effects: RunEffects, repo: string, working: WorkingRepoResolution): string[] {
  const remotes = working.repo?.name === repo && working.originUrl !== undefined ? [working.originUrl] : [];
  const listing = effects.listRegisteredRepos();
  if ('repos' in listing) {
    for (const registered of listing.repos) {
      if (registered.name !== repo) continue;

      const url = effects.readOriginUrl(expandHome(registered.path, effects.homeDir()));
      if (url !== undefined) remotes.push(url);
    }
  }

  return [...new Set(remotes.flatMap((url) => composeRepoUrls(url)))];
}

/** Names a count of work items, in the singular for one. */
function countWorkItems(count: number): string {
  return count === 1 ? '1 work item' : `${count} work items`;
}

/** Returns a reader that resolves the working directory's repo once, on its first call. */
function createWorkingRepoReader(effects: RunEffects): () => WorkingRepoResolution {
  let resolution: WorkingRepoResolution | undefined;

  return () => {
    resolution ??= resolveWorkingRepo(effects);

    return resolution;
  };
}

/**
 * Returns a reader that builds the worktree index once, on its first call. When the registry cannot be listed, it
 * says so on stderr and yields an empty index.
 */
function createWorktreeIndexReader(effects: RunEffects, projectKey: string): () => WorktreeIndex {
  let index: WorktreeIndex | undefined;

  return () => {
    if (index !== undefined) return index;

    const built = buildWorktreeIndex(effects, projectKey);
    if ('failure' in built) {
      effects.writeError(`Cannot list the repo registry (${built.failure}); skipping local worktrees.\n`);
      index = new Map();
    } else {
      index = built.index;
    }

    return index;
  };
}

/** Reads `--limit`, which is a positive integer written in decimal digits. */
function parseLimit(value: string): number {
  if (!/^[1-9]\d*$/.test(value)) throw new Error('--limit takes a positive integer.');

  return Number(value);
}

/** Reads `--repo`, which is `all` or a repo name of the form that `repo set` accepts. */
function parseRepo(value: string): string {
  assertRepoName(value);

  return value;
}

/**
 * Resolves the repos of the listed work items, prints those whose repos include the repo when the listing is held
 * to one, and records in the ledger the repos that a fallback found. A ledger that cannot be written leaves the
 * listing intact, with a note on stderr.
 */
function reportListing(
  effects: RunEffects,
  summaries: ReadonlyArray<IssueSummary<string>>,
  sources: RepoSources & { readonly repo: string | undefined },
): void {
  const { ledger, repo } = sources;
  const { found, reposByKey } = resolveWorkItemRepos(summaries, sources);
  const rows =
    repo === undefined ? summaries : summaries.filter(({ key }) => reposByKey.get(key)?.includes(repo) === true);
  if (rows.length > 0) effects.write(`${renderIssueList(rows, effects.now(), reposByKey)}\n`);

  if (found.size === 0) return;

  try {
    writeLedger(effects, new Map([...ledger, ...found]));
  } catch (error) {
    const reason = describeError(error);
    effects.writeError(
      `Cannot record the repos of ${countWorkItems(found.size)} in the ledger (${reason}); the listing is complete.\n`,
    );
    return;
  }
  effects.writeError(`Recorded the repos of ${countWorkItems(found.size)} in the ledger.\n`);
}

/**
 * Chooses how the search matches the repo in the repo field: through `~` on its name when Jira reports that the
 * field supports `~`, else through `in`, or else `=`, on the URLs that the repo's remotes compose, since a field
 * without `~` matches only a whole value. A field that supports neither `~` nor `=`, that the site does not list, or
 * for whose repo no URL is known is left out of the search, with a note on stderr.
 */
async function selectFieldMatch(
  effects: RunEffects,
  request: JiraRequest,
  fieldId: string,
  repo: string,
  readRepoUrls: () => readonly string[],
): Promise<RepoFieldMatch | undefined> {
  const operators = await findCustomFieldOperators(request, fieldId);
  if (operators?.includes('~') === true) return { fieldId, operator: '~', values: [repo] };

  if (operators?.includes('=') === true) {
    const values = readRepoUrls();
    if (values.length > 0) return { fieldId, operator: operators.includes('in') ? 'in' : '=', values };

    effects.writeError(
      `The repo field ${fieldId} supports = but not ~, and no origin URL is known for ${repo} in the working directory or the repo registry; --repo does not select through it.\n`,
    );
    return undefined;
  }

  const fault =
    operators === undefined ? 'is not listed by the site, or not visible to this account' : 'supports neither = nor ~';
  effects.writeError(`The repo field ${fieldId} ${fault}; --repo does not select through it.\n`);

  return undefined;
}

/** Chooses the project to list, naming the sources that it checked when neither supplies one. */
function selectProjectKey(flag: string | undefined, loaded: LoadedProjectSpec | undefined, cwd: string): string {
  if (flag !== undefined && flag !== '') return flag;
  if (loaded?.spec.projectKey !== undefined) return loaded.spec.projectKey;

  const specSource =
    loaded === undefined
      ? `the search found no jira-project-spec.json at or above ${cwd}`
      : `${loaded.path} does not set \`projectKey\``;

  throw new UsageError(`A project key is required: pass --project, or set \`projectKey\` in the spec; ${specSource}.`);
}

/**
 * Selects the keys of the project's work items for which the ledger records the repo, and those that the ledger
 * lacks and the repo's worktrees encode.
 */
function selectRepoKeys(
  ledger: WorkItemLedger,
  readWorktreeIndex: () => WorktreeIndex,
  projectKey: string,
  repo: string,
): string[] {
  const prefix = `${projectKey.toUpperCase()}-`;
  const recorded = [...ledger].filter(([key, repos]) => key.startsWith(prefix) && repos.includes(repo));
  const encoded = [...readWorktreeIndex()].filter(([key, repos]) => !ledger.has(key) && repos.includes(repo));

  return [...recorded, ...encoded].map(([key]) => key);
}

/**
 * Returns effects whose registry listing is read once and shared by the worktree index and the URL lookup, so a
 * registry that cannot be listed is reported once.
 */
function shareRegistryListing(effects: RunEffects): RunEffects {
  let listing: ReturnType<RunEffects['listRegisteredRepos']> | undefined;

  return {
    ...effects,
    listRegisteredRepos: () => {
      listing ??= effects.listRegisteredRepos();

      return listing;
    },
  };
}

// endregion | Helpers
