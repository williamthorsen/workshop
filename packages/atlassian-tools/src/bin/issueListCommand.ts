import { listIssueSummaries } from '@williamthorsen/toolbelt.atlassian/candidate';
import { type Command, createCli, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { assertRepoName } from './assertRepoName.ts';
import { composeIssueListJql, ISSUE_STATES } from './composeIssueListJql.ts';
import { createSubcommandRequest, CREDENTIAL_OPTIONS } from './createSubcommandRequest.ts';
import { deriveRepoName } from './deriveRepoName.ts';
import { type LoadedProjectSpec, loadProjectSpec } from './loadProjectSpec.ts';
import { renderIssueList } from './renderIssueList.ts';
import { EXIT_OK, reportFailures } from './reportFailures.ts';
import type { RunEffects } from './RunEffects.ts';
import { readLedger, type WorkItemLedger } from './work-item-ledger.ts';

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
category. REPOS lists the repos that \`thor-jira repo set\` recorded in the local ledger. Each of PARENT, BLOCKERS,
and REPOS is absent when none of the listed work items has a value for it. UPDATED reads as an approximate age, such
as ~2d ago, in minutes, hours, days, 30-day months, or years.

\`open\` lists the work items outside the Done status category, \`closed\` those in it, and \`all\` both.

--repo lists only the work items for which the ledger records that repo, and \`--repo all\` lists every work item,
so \`all\` cannot name a repo. Without the flag, inside a git repo with an \`origin\` remote, the repo is the last
path segment of that remote's URL, without \`.git\`, and a note on stderr names it; outside a repo, or in one
without \`origin\`, every work item is listed. Jira refuses the search when the ledger records the repo for a
work item that no longer exists, and its message names the key.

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
  run: ({ context: effects, flags, stderr }) =>
    reportFailures(stderr, async () => {
      const loaded = loadProjectSpec(effects, flags.spec);
      const projectKey = selectProjectKey(flags.project, loaded, effects.cwd());
      const ledger = readLedger(effects);

      const repo = flags.repo ?? inferRepo(effects);
      if (flags.repo === undefined && repo !== undefined) {
        effects.writeError(`Listing the work items recorded for ${repo}; pass --repo all to list every one.\n`);
      }
      const keys = repo === undefined || repo === ALL_REPOS ? undefined : selectRepoKeys(ledger, projectKey, repo);
      if (keys?.length === 0) return EXIT_OK;

      const request = await createSubcommandRequest(effects, flags, loaded?.spec);
      const jql = composeIssueListJql({ keys, projectKey, state: flags.state });
      const summaries = await listIssueSummaries(request, { jql, limit: flags.limit });
      if (summaries.length > 0) effects.write(`${renderIssueList(summaries, effects.now(), ledger)}\n`);

      return EXIT_OK;
    }),
});

// region | Helpers

/** Names the repo of the working directory from its `origin` remote, or `undefined` when it has none. */
function inferRepo(effects: RunEffects): string | undefined {
  const url = effects.readOriginUrl(effects.cwd());

  return url === undefined ? undefined : deriveRepoName(url);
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

/** Selects the keys of the project's work items for which the ledger records the repo. */
function selectRepoKeys(ledger: WorkItemLedger, projectKey: string, repo: string): string[] {
  const prefix = `${projectKey.toUpperCase()}-`;

  return [...ledger].filter(([key, repos]) => key.startsWith(prefix) && repos.includes(repo)).map(([key]) => key);
}

// endregion | Helpers
