import { createCli, type Group, UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { assertRepoName } from './assertRepoName.ts';
import { countWorkItems } from './countWorkItems.ts';
import { EXIT_NO_RESULT, EXIT_OK, reportFailures } from './reportFailures.ts';
import { resolveWorkingRepo } from './resolveWorkingRepo.ts';
import type { RunEffects } from './RunEffects.ts';
import { LEDGER_PATH, readLedger, type WorkItemLedger, writeLedger } from './work-item-ledger.ts';

const WORK_ITEM_KEY_PATTERN = /^[A-Z][A-Z0-9_]*-[1-9]\d*$/;

const LEDGER_EPILOG = `The ledger is ~/${LEDGER_PATH}, a file on this machine outside any repo. It is the record of
which repos a work item's work belongs to, and nothing is written to Jira. A missing ledger is an empty one.`;

const { defineCommand, defineGroup } = createCli<RunEffects>();

/** The `repo set` command, which replaces the repos recorded for a work item. */
const repoSetCommand = defineCommand({
  summary: 'Record the repos to which a work item belongs',
  description: "Record the repos in which a work item's work is done, replacing any that were recorded for it.",
  epilog: `A repo is any name without whitespace or commas; the name under which the repo registry
(~/.config/repos.yaml) lists the repo keeps the names consistent. A repo named twice is recorded once.

Without repos, the work item is recorded for the working directory's repo: the name of the entry of
\`thor-repo list\` whose path is the main worktree of the working directory's clone, so a linked worktree resolves
like its main clone; else the last path segment of the \`origin\` remote's URL, without \`.git\`. Outside a repo, or
in an unregistered one without \`origin\`, the command refuses.

${LEDGER_EPILOG}`,
  operands: [
    { name: 'key', description: 'The work item key, such as PROJ-123' },
    {
      name: 'repos',
      description: "The repos in which its work is done; defaults to the working directory's repo",
      optional: true,
      variadic: true,
    },
  ],
  run: ({ context: effects, operands, stderr }) =>
    reportFailures(stderr, () => {
      const key = normalizeKey(operands.key);
      const repos = operands.repos.length > 0 ? parseRepos(operands.repos) : [resolveRecordedRepo(effects, key)];

      const ledger = new Map(readLedger(effects));
      ledger.set(key, repos);
      writeLedger(effects, ledger);

      effects.write(`Recorded ${key}: ${repos.join(', ')}.\n`);
      return EXIT_OK;
    }),
});

/** The `repo rename` command, which replaces one repo name with another in every ledger record. */
const repoRenameCommand = defineCommand({
  summary: 'Replace a repo name in every record',
  description: 'Replace a repo name with another in every work item record of the ledger.',
  epilog: `A record that lists both names keeps one. This is how two names recorded for one repo, such as the last
path segment of its \`origin\` and the name under which the repo registry lists it, become one. When no record lists
<old>, the ledger is left unchanged.

${LEDGER_EPILOG}`,
  operands: [
    { name: 'old', description: 'The repo name to replace' },
    { name: 'new', description: 'The repo name that replaces it' },
  ],
  run: ({ context: effects, operands, stderr }) =>
    reportFailures(stderr, () => {
      assertRepoName(operands.old);
      assertRepoName(operands.new);
      if (operands.old === operands.new) {
        throw new UsageError(`Cannot rename ${operands.old} to itself: pass two different repo names.`);
      }

      const { changed, ledger } = renameRepo(readLedger(effects), operands.old, operands.new);
      if (changed === 0) {
        effects.write(`No work item records ${operands.old}; the ledger is unchanged.\n`);
        return EXIT_OK;
      }

      writeLedger(effects, ledger);
      effects.write(`Renamed ${operands.old} to ${operands.new} in ${countWorkItems(changed)}.\n`);
      return EXIT_OK;
    }),
});

/** The `repo show` command, which prints the repos recorded for a work item. */
const repoShowCommand = defineCommand({
  summary: 'Print the repos recorded for a work item',
  description: 'Print the repos recorded for a work item, one per line.',
  epilog: `Exits 1 when no repo is recorded for the work item.

${LEDGER_EPILOG}`,
  operands: [{ name: 'key', description: 'The work item key, such as PROJ-123' }],
  run: ({ context: effects, operands, stderr }) =>
    reportFailures(stderr, () => {
      const key = normalizeKey(operands.key);
      const repos = readLedger(effects).get(key);

      if (repos === undefined || repos.length === 0) {
        effects.write(`No repo is recorded for ${key}.\n`);
        return EXIT_NO_RESULT;
      }

      effects.write(`${repos.join('\n')}\n`);
      return EXIT_OK;
    }),
});

/**
 * The `repo` command group, which records in a local ledger the repos to which each work item belongs.
 *
 * @internal
 */
export const repoGroup: Group<RunEffects> = defineGroup({
  summary: 'Record, print, and rename the repos to which work items belong',
  description:
    "Record, print, and rename, in a ledger on this machine, the repos in which each work item's work is done.",
  epilog: LEDGER_EPILOG,
  commands: { rename: repoRenameCommand, set: repoSetCommand, show: repoShowCommand },
});

// region | Helpers

/** Upper-cases a work item key and refuses one that is not of the form `PROJ-123`. */
function normalizeKey(raw: string): string {
  const key = raw.toUpperCase();
  if (!WORK_ITEM_KEY_PATTERN.test(key)) {
    throw new UsageError(
      `Invalid work item key: ${raw}. Expected a project key, a hyphen, and a number, such as PROJ-123.`,
    );
  }

  return key;
}

/** Refuses a name that is empty or contains whitespace or a comma, and drops repeated names. */
function parseRepos(raw: readonly string[]): string[] {
  for (const repo of raw) assertRepoName(repo);

  return [...new Set(raw)];
}

/**
 * Replaces a repo name in each record that lists it, keeping the first of any duplicate that results, and counts
 * the records that changed.
 */
function renameRepo(
  ledger: WorkItemLedger,
  from: string,
  to: string,
): { readonly changed: number; readonly ledger: WorkItemLedger } {
  let changed = 0;
  const renamed = new Map<string, readonly string[]>();
  for (const [key, repos] of ledger) {
    const next = [...new Set(repos.map((repo) => (repo === from ? to : repo)))];
    if (next.length !== repos.length || next.some((repo, index) => repo !== repos[index])) changed += 1;
    renamed.set(key, next);
  }

  return { changed, ledger: renamed };
}

/**
 * Resolves the working directory's repo for `repo set` without repos, refusing when it does not resolve, and notes on
 * stderr a name taken from `origin` because the registry could not be listed.
 */
function resolveRecordedRepo(effects: RunEffects, key: string): string {
  const { registryFailure, repo } = resolveWorkingRepo(effects);
  if (repo === undefined) {
    const failure = registryFailure === undefined ? '' : ` The repo registry could not be listed (${registryFailure}).`;
    throw new UsageError(
      `No repo to record for ${key}: pass one, or run repo set in a clone that the repo registry lists or that has an origin remote.${failure}`,
    );
  }
  if (registryFailure !== undefined) {
    effects.writeError(
      `Cannot list the repo registry (${registryFailure}); recorded ${repo.name} from origin's URL.\n`,
    );
  }

  return repo.name;
}

// endregion | Helpers
