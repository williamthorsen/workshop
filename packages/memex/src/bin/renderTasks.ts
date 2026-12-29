import { serializeReadout } from '@williamthorsen/readout';

import { EXIT_OK } from './exitCodes.ts';
import type { ListedTask, TasksResult } from './listTasks.ts';
import type { RenderedOutput } from './renderCheck.ts';
import { renderFailure } from './renderGet.ts';

/**
 * Renders the open tasks that `memex task list` found: one line per task, its due date, `overdue` or nothing, its
 * path, and its title, separated by tabs, or under `json` one JSON document. An empty result prints nothing in text
 * and succeeds.
 */
export function renderTasks(result: TasksResult, options: { readonly json: boolean }): RenderedOutput {
  if (result.kind !== 'tasks') return renderFailure('task list', result);
  if (options.json) {
    const data = { tasks: result.tasks };
    return { exitCode: EXIT_OK, stderr: '', stdout: `${serializeReadout({ data, sensitive: [] })}\n` };
  }
  return { exitCode: EXIT_OK, stderr: '', stdout: result.tasks.map(renderLine).join('') };
}

// region | Helpers

/** Renders a task as its due date, its overdue mark, its path, and its title, separated by tabs. */
function renderLine(task: ListedTask): string {
  const dueAt = task.fields['due-at'];
  const title = task.fields['title'];
  return [
    typeof dueAt === 'string' ? dueAt : '',
    task.overdue ? 'overdue' : '',
    task.path,
    typeof title === 'string' ? title : '',
  ]
    .join('\t')
    .concat('\n');
}

// endregion | Helpers
