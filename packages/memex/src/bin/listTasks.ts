import { displayPath, openContainingStore, type UnopenableStore } from './openContainingStore.ts';
import type { ListedRecord } from './queryRecords.ts';

/** An open task as `memex task list` shows it: a listed record and whether its due date has passed. */
export interface ListedTask extends ListedRecord {
  readonly overdue: boolean;
}

/** The open tasks that `memex task list` found, ordered by when they are due, or the reason that it could not run. */
export type TasksResult = UnopenableStore | { readonly kind: 'tasks'; readonly tasks: ListedTask[] };

/** Returns the open tasks of the store that contains the working directory, as of the given moment. */
export async function listTasks(options: { readonly cwd: string; readonly at: Date }): Promise<TasksResult> {
  const opened = await openContainingStore(options.cwd, 'run memex task list inside a store');
  if (opened.kind === 'unopenable') return opened;
  const tasks = opened.set.openTasks(options.at).map(({ record, overdue }) => ({
    id: record.id,
    path: displayPath(opened, record.path),
    storeId: record.storeId,
    fields: record.fields,
    overdue,
  }));
  return { kind: 'tasks', tasks };
}
