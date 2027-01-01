import { type Command, createCli } from '@williamthorsen/toolbelt.cli/candidate';

import { renderRun } from './renderRun.ts';
import type { RunEffects } from './run.ts';
import { runSources } from './runSources.ts';
import { writeOutput } from './writeOutput.ts';

const { defineCommand } = createCli<RunEffects>();

const RUN_DESCRIPTION = `Run the ingestion loop of the store that contains the working directory: read each Gmail source
that ingest/config.yaml declares and each source that a feed names, keep the items that its watermark does not cover,
drop the items of excluded senders and labels and those that already have an evidence record, pass each group of new
items and its context to the judge within the budget that ingest/config.yaml sets, write the judge's records through
memex, and write ingest/state.json. A Gmail source is a sources entry with the keys type: gmail, account, and an
optional start; it reads the mailbox with the credential that auth gmail stored for the account, and the package's
docs/design.md states the config. --feed is optional when the config declares a Gmail source. Each group that writes
records is committed with the state as advanced through it, and nothing else, so the store must be in a git work tree; a
state that advances after the last group is committed alone. The after-commit command that ingest/config.yaml sets runs
in the store after each commit. An update to a record file with uncommitted changes is rejected, and a group whose files
fail memex's validation is restored and judged again by the next run. The judge is Claude, with the model that
ingest/config.yaml sets under judge.model, and its credential is ANTHROPIC_API_KEY or an ant auth login profile; a group
whose judgment is not a valid list of actions is reported and judged again by the next run. With triage in
ingest/config.yaml (endpoint, model, threshold, max-chars), a local decision-model server, such as the one that
thor-decide start runs, first scores how likely each group is to lead to a record: a group scored below the threshold is
skipped, settled without a judge call and without counting against the budget, and a group that the server cannot score
goes to the judge. --source runs one source, Gmail or the feed's, reads no other source, and leaves the state of the
others unchanged. --dry-run writes the records into a temporary copy of the store and reports them, leaving the store
and its state unchanged and committing nothing; it still reads the sources and calls the judge. The feed is JSON Lines,
from a file or from stdin with --feed -; the package's docs/design.md states its format.

--examples records a calibration example for each group that the judge judges, for thor-decide calibrate --examples: one
JSON line with the id <source>/<group>/<newest item id>, the state that the triage would ask about, bounded by the
config's triage.max-chars, and a label that is true when the judge returned a create, update, or propose. The run then
does not triage, so it judges every group within the budget. It merges the examples into an existing file by id,
replacing an id that it records again, and rewrites the file after each judgment, so a run that ends on an error keeps
the examples recorded before it; a dry run writes the file too. memex-ingest triage question prints the question that
goes with them. --verdicts, with --examples and --dry-run, replays recorded verdicts in place of the judge, so that
groups that a judge has already judged become examples without a model call: JSON Lines, one {"group", "source",
"actions"} per group, where source is optional, other keys are ignored, and actions are the judge's create, update, and
propose actions. A replay spends no judge calls, so the config's budget does not bound it; a group without a recorded
verdict ends the run.

Each source prints on a line of its own: its id, its status (complete, incomplete, unfinished when the budget ran out or
a group could not be judged, or unreadable), the items read, the new ones, those excluded, those already recorded, those
judged, the records written, the proposals, the rejected actions, and its error, separated by tabs. Stderr names each
record written, each proposal, each rejected action with memex's findings, each restored group with its findings, each
judgment failure, and each commit, then states the groups that the triage skipped, the judge calls, and whether the
state was written, with the examples written under --examples; stderr also names each group that the triage skipped,
with its score, and each that it could not score. --json prints the report alone: {"sources": [...], "judgeCalls",
"budgetExhausted", "stateWritten", "writes": [...], "proposals": [...], "rejections": [...], "commits": [...],
"restorations": [...], "judgeFailures": [...], "triageSkips": [...], "triageFailures": [...], "contextOmitted",
"dryRun"}, "triage" with the model and threshold when the config declares a triage and the run triaged, "examples" with
the file's "path" and the examples "written" under --examples, and "lockReclaimed" when the run replaced a stale lock.

A source that cannot be read keeps its state, the other sources still run, and the run exits 1. A Gmail source whose
credential is missing or unusable, or whose refresh token Google refuses, cannot be read, and its error names
memex-ingest auth gmail <account>. A store outside a git work tree or an ingest/state.json with uncommitted changes
makes the run exit 1 before it judges anything, and a failed commit restores that group and the state and makes the run
exit 1. An after-commit command that fails keeps its commit and makes the run exit 1, leaving the groups after it for
the next run. An examples file that is invalid or cannot be written makes the run exit 1 before it reads any source, and
--examples in a store whose config does not declare triage makes it exit 2. A verdicts file that is invalid or cannot be
read, or a group without a recorded verdict, makes the run exit 1, and --verdicts without --examples and --dry-run, or a
verdicts path that does not exist, makes it exit 2. A rejected action, a restored group, or a judgment failure does not
change the exit code. An error of the model's API, such as a missing credential, ends the run and exits 1, leaving the
groups before it committed.`;

const RUN_EPILOG = `Examples:
  memex-ingest run
  memex-ingest run --feed items.jsonl
  memex-ingest run --feed items.jsonl --dry-run
  memex-ingest run --examples examples.jsonl --dry-run
  memex-ingest run --feed items.jsonl --verdicts verdicts.jsonl --examples examples.jsonl --dry-run
  fetch-mail | memex-ingest run --feed - --source mail --json`;

/** The `run` command, which runs the ingestion loop over the configured Gmail sources and a feed. */
export const runCommand: Command<RunEffects> = defineCommand({
  summary: 'Run the ingestion loop over the Gmail sources and a feed, and report per source',
  description: RUN_DESCRIPTION,
  epilog: RUN_EPILOG,
  flags: {
    dryRun: { type: 'boolean', description: 'Report the writes and leave the store and its state unchanged' },
    examples: {
      type: 'string',
      description: "Record each judged group's calibration example in this file, and do not triage",
      valueHint: 'path',
    },
    feed: {
      type: 'string',
      description: 'The feed to read, or - for stdin; required without a Gmail source',
      valueHint: 'path|-',
    },
    json: { type: 'boolean', description: 'Print the report as JSON' },
    source: { type: 'string', description: "Run only this source, Gmail or the feed's", valueHint: 'id' },
    verdicts: {
      type: 'string',
      description: 'Replay the recorded verdicts in this file in place of the judge; requires --examples and --dry-run',
      valueHint: 'path',
    },
  },
  run: async ({ context, flags, stderr, stdout }) => {
    const result = await runSources({
      feed: flags.feed,
      source: flags.source,
      dryRun: flags.dryRun,
      examples: flags.examples,
      verdicts: flags.verdicts,
      effects: context,
    });
    return writeOutput(renderRun(result, { json: flags.json }), { stderr, stdout });
  },
});
