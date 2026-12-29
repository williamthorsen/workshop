import { createCli, type Group } from '@williamthorsen/toolbelt.cli/candidate';

import { listTasks } from './listTasks.ts';
import { renderTasks } from './renderTasks.ts';
import type { RunEffects } from './run.ts';
import { writeOutput } from './writeOutput.ts';

const { defineCommand, defineGroup } = createCli<RunEffects>();

const TASK_LIST_DESCRIPTION = `List the open tasks of the store that contains the working directory: the tasks whose status is open,
whatever their progress, ordered by when they are due. A task is overdue once its due-at has passed: a timestamp at
that moment, and a date, a month, or a year once its whole span in UTC has passed, so 2026-03 is overdue from
2026-04-01. Tasks are ordered by the start of their due-at, then by its end, then by path; a task without a due-at,
or with one that cannot be read, comes last and is never overdue.

Each task prints on a line of its own: its due-at as stored, overdue or nothing, its file relative to the working
directory, and its title, separated by tabs. --json prints {"tasks": [...]}, each with its id, path, store id,
fields, and overdue. An empty result prints nothing, or {"tasks": []} under --json, and succeeds.`;

const TASK_LIST_EPILOG = `Examples:
  memex task list
  memex task list --json | jq -r '.tasks[] | select(.overdue) | .path'`;

/** The `task` command group, which works with the tasks of a store. */
export const taskGroup: Group<RunEffects> = defineGroup({
  summary: 'Work with the tasks of a store',
  commands: {
    list: defineCommand({
      summary: 'List the open tasks by due date, marking the overdue ones',
      description: TASK_LIST_DESCRIPTION,
      epilog: TASK_LIST_EPILOG,
      flags: {
        json: { type: 'boolean', description: 'Print the tasks as JSON' },
      },
      run: async ({ context, flags, stderr, stdout }) => {
        const result = await listTasks({ cwd: context.cwd(), at: context.now() });
        return writeOutput(renderTasks(result, { json: flags.json }), { stderr, stdout });
      },
    }),
  },
});
