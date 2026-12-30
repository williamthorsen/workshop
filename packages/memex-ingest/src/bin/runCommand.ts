import { type Command, createCli } from '@williamthorsen/toolbelt.cli/candidate';

import { renderRun } from './renderRun.ts';
import type { RunEffects } from './run.ts';
import { runFeed } from './runFeed.ts';
import { writeOutput } from './writeOutput.ts';

const { defineCommand } = createCli<RunEffects>();

const RUN_DESCRIPTION = `Run the ingestion loop of the store that contains the working directory over a feed: read each
source that the feed names, keep the items that its watermark does not cover, drop the items of excluded senders and
labels and those that already have an evidence record, pass each group of new items and its context to the judge within
the budget that ingest/config.yaml sets, write the judge's records through memex, and write ingest/state.json. Each
group that writes records is committed with the state as advanced through it, and nothing else, so the store must be in
a git work tree; a state that advances after the last group is committed alone. The after-commit command that
ingest/config.yaml sets runs in the store after each commit. An update to a record file with uncommitted changes is
rejected, and a group whose files fail memex's validation is restored and judged again by the next run. The judge is
Claude, with the model that ingest/config.yaml sets under judge.model, and its credential is ANTHROPIC_API_KEY or an ant
auth login profile; a group whose judgment is not a valid list of actions is reported and judged again by the next run.
--source runs one source and leaves the state of the others unchanged. --dry-run writes the records into a temporary
copy of the store and reports them, leaving the store and its state unchanged and committing nothing; it still calls the
judge. The feed is JSON Lines, from a file or from stdin with --feed -; the package's docs/design.md states its format
and the config.

Each source prints on a line of its own: its id, its status (complete, incomplete, unfinished when the budget ran out or
a group could not be judged, or unreadable), the items read, the new ones, those excluded, those already recorded, those
judged, the records written, the proposals, the rejected actions, and its error, separated by tabs. Stderr names each
record written, each proposal, each rejected action with memex's findings, each restored group with its findings, each
judgment failure, and each commit, then states the judge calls and whether the state was written. --json prints the
report alone: {"sources": [...], "judgeCalls", "budgetExhausted", "stateWritten", "writes": [...], "proposals": [...],
"rejections": [...], "commits": [...], "restorations": [...], "judgeFailures": [...], "contextOmitted", "dryRun"}, and
"lockReclaimed" when the run replaced a stale lock.

A source that cannot be read keeps its state, the other sources still run, and the run exits 1. A store outside a git
work tree or an ingest/state.json with uncommitted changes makes the run exit 1 before it judges anything, and a failed
commit restores that group and the state and makes the run exit 1. An after-commit command that fails keeps its commit
and makes the run exit 1, leaving the groups after it for the next run. A rejected action, a restored group, or a
judgment failure does not change the exit code. An error of the model's API, such as a missing credential, ends the run
and exits 1, leaving the groups before it committed.`;

const RUN_EPILOG = `Examples:
  memex-ingest run --feed items.jsonl
  memex-ingest run --feed items.jsonl --dry-run
  fetch-mail | memex-ingest run --feed - --source mail --json`;

/** The `run` command, which runs the ingestion loop over a feed. */
export const runCommand: Command<RunEffects> = defineCommand({
  summary: 'Run the ingestion loop over a feed and report per source',
  description: RUN_DESCRIPTION,
  epilog: RUN_EPILOG,
  flags: {
    dryRun: { type: 'boolean', description: 'Report the writes and leave the store and its state unchanged' },
    feed: { type: 'string', description: 'The feed to read, or - for stdin (required)', valueHint: 'path|-' },
    json: { type: 'boolean', description: 'Print the report as JSON' },
    source: { type: 'string', description: 'Run only this source of the feed', valueHint: 'id' },
  },
  run: async ({ context, flags, stderr, stdout }) => {
    const result = await runFeed({
      feed: flags.feed,
      source: flags.source,
      dryRun: flags.dryRun,
      effects: context,
    });
    return writeOutput(renderRun(result, { json: flags.json }), { stderr, stdout });
  },
});
