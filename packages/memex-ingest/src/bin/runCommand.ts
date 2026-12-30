import { type Command, createCli } from '@williamthorsen/toolbelt.cli/candidate';

import { renderRun } from './renderRun.ts';
import type { RunEffects } from './run.ts';
import { runFeed } from './runFeed.ts';
import { writeOutput } from './writeOutput.ts';

const { defineCommand } = createCli<RunEffects>();

const RUN_DESCRIPTION = `Run the ingestion loop of the store that contains the working directory over a feed: read each source that the
feed names, keep the items that its watermark does not cover, drop the items of excluded senders and labels, pass
each group of new items to the judge within the budget that ingest/config.yaml sets, and write ingest/state.json.
--source runs one source and leaves the state of the others unchanged. The feed is JSON Lines, from a file or from
stdin with --feed -; the package's docs/design.md states its format.

Each source prints on a line of its own: its id, its status (complete, incomplete, unfinished when the budget ran
out, or unreadable), the items read, the new ones, those excluded, those judged, and its error, separated by tabs.
A summary on stderr states the judge calls and whether the state was written. --json prints the report alone:
{"sources": [...], "judgeCalls", "budgetExhausted", "stateWritten"}, and "lockReclaimed" when the run replaced a
stale lock.

A source that cannot be read keeps its state, the other sources still run, and the run exits 1. This release does
not include a judge, so run exits 2 without reading the feed or touching the state.`;

const RUN_EPILOG = `Examples:
  memex-ingest run --feed items.jsonl
  fetch-mail | memex-ingest run --feed - --source mail --json`;

/** The `run` command, which runs the ingestion loop over a feed. */
export const runCommand: Command<RunEffects> = defineCommand({
  summary: 'Run the ingestion loop over a feed and report per source',
  description: RUN_DESCRIPTION,
  epilog: RUN_EPILOG,
  flags: {
    feed: { type: 'string', description: 'The feed to read, or - for stdin (required)', valueHint: 'path|-' },
    json: { type: 'boolean', description: 'Print the report as JSON' },
    source: { type: 'string', description: 'Run only this source of the feed', valueHint: 'id' },
  },
  run: async ({ context, flags, stderr, stdout }) => {
    const result = await runFeed({ feed: flags.feed, source: flags.source, effects: context });
    return writeOutput(renderRun(result, { json: flags.json }), { stderr, stdout });
  },
});
