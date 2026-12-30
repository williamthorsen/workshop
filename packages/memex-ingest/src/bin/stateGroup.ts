import { createCli, type Group } from '@williamthorsen/toolbelt.cli/candidate';

import { renderState } from './renderState.ts';
import type { RunEffects } from './run.ts';
import { showState } from './showState.ts';
import { writeOutput } from './writeOutput.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

const STATE_SHOW_DESCRIPTION = `Print where each source of the store that contains the working directory resumes, from ingest/state.json,
without waiting for a run that holds the state's lock.

Each source prints on a line of its own, in code-point order of its id: its id, the time at which a run last read
it completely, its cursor, its watermark's time, and the number of items that the watermark lists, separated by
tabs. A source that no run has finished reading has an empty read time, and one without a cursor an empty cursor.
A fetcher resumes a source from its cursor; the run then judges only the items that the watermark does not cover:
those at or after its time that it does not list.

--json prints {"sources": [...]}, each with its id, cursor, watermark ({"time", "items": [{"id", "time"}]}), and
readAt, with null where the state has none. A store without a state prints nothing, or {"sources": []} under
--json, and succeeds.`;

const STATE_SHOW_EPILOG = `Examples:
  memex-ingest state show
  memex-ingest state show --json | jq -r '.sources[] | select(.id == "mail") | .cursor'`;

/** The `state` command group, which reads a store's ingestion state. */
export const stateGroup: Group<RunEffects> = defineGroup({
  summary: "Read the store's ingestion state",
  commands: {
    show: defineCommand({
      summary: "Print each source's cursor, watermark, and read time",
      description: STATE_SHOW_DESCRIPTION,
      epilog: STATE_SHOW_EPILOG,
      flags: {
        json: { type: 'boolean', description: 'Print the state as JSON' },
      },
      run: async ({ context, flags, stderr, stdout }) => {
        const result = await showState(context.cwd());
        return writeOutput(renderState(result, { json: flags.json }), { stderr, stdout });
      },
    }),
  },
});
