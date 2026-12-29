import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import { openStores } from '../openStores.ts';

const AT = new Date('2026-04-01T00:00:00Z');

describe('StoreSet.openTasks', () => {
  it('lists only the open tasks, whatever their progress', async () => {
    using tree = createTempTree(
      renderStore({
        a: task({ title: 'Open', progress: 'waiting' }),
        b: task({ title: 'Done', status: 'done', 'closed-by': ['x--01JH0000000000000000000009'] }),
        c: task({ title: 'Cancelled', status: 'cancelled' }),
        d: { title: 'Not a task', status: 'open' },
      }),
    );

    const stores = await openStores([tree.resolve('.')]);

    expect(titles(stores.openTasks(AT))).toStrictEqual(['Open']);
  });

  it.each([
    ['2026-03-31T23:59:59Z', true],
    ['2026-04-01T00:00:00Z', true],
    ['2026-04-01T00:00:01Z', false],
    ['2026-03-31', true],
    ['2026-04-01', false],
    ['2026-03', true],
    ['2026-04', false],
    ['2025', true],
    ['2026', false],
  ])('marks a task due %j as overdue: %s', async (dueAt, overdue) => {
    using tree = createTempTree(renderStore({ a: task({ 'due-at': dueAt }) }));

    const stores = await openStores([tree.resolve('.')]);

    expect(stores.openTasks(AT).map((entry) => entry.overdue)).toStrictEqual([overdue]);
  });

  it('orders by the start of the due span, then its end, then path, with undated tasks last', async () => {
    using tree = createTempTree(
      renderStore({
        a: task({ title: 'Undated' }),
        b: task({ title: 'March', 'due-at': '2026-03' }),
        c: task({ title: 'Unreadable', 'due-at': 'soon' }),
        d: task({ title: 'First of March', 'due-at': '2026-03-01' }),
        e: task({ title: 'Year', 'due-at': '2025' }),
        f: task({ title: 'Also March', 'due-at': '2026-03' }),
      }),
    );

    const stores = await openStores([tree.resolve('.')]);

    expect(titles(stores.openTasks(AT))).toStrictEqual([
      'Year',
      'First of March',
      'March',
      'Also March',
      'Undated',
      'Unreadable',
    ]);
    expect(stores.openTasks(AT).find((entry) => entry.record.fields['title'] === 'Unreadable')?.overdue).toBe(false);
  });

  it('lists the open tasks of every opened store', async () => {
    using tree = createTempTree({
      ...prefix('one', renderStore({ a: task({ title: 'Later', 'due-at': '2026-06' }) }, 'one')),
      ...prefix('two', renderStore({ a: task({ title: 'Sooner', 'due-at': '2026-05' }) }, 'two')),
    });

    const stores = await openStores([tree.resolve('one'), tree.resolve('two')]);

    expect(titles(stores.openTasks(AT))).toStrictEqual(['Sooner', 'Later']);
  });

  it('compares with the current time by default', async () => {
    using tree = createTempTree(renderStore({ a: task({ 'due-at': '2000' }) }));

    const stores = await openStores([tree.resolve('.')]);

    expect(stores.openTasks().map((entry) => entry.overdue)).toStrictEqual([true]);
  });
});

// region | Helpers

/** Returns the files of a tree with each path placed under the given directory. */
function prefix(directory: string, files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).map(([file, text]) => [`${directory}/${file}`, text]));
}

/**
 * Returns the files of a store that declares tasks, given each record's fields by its slug. Each record gets an id in
 * the order given, and its file is named for the slug and the id under `records/tasks/`.
 */
function renderStore(records: Record<string, Record<string, unknown>>, id = 'test-store'): Record<string, string> {
  const files: Record<string, string> = {
    'store.yaml': renderManifest({ id, 'record-types': { assertion: {}, task: {} } }),
  };
  for (const [index, [slug, fields]] of Object.entries(records).entries()) {
    const recordId = `01JH${String(index + 1).padStart(22, '0')}`;
    files[`records/tasks/${slug}--${recordId}.md`] = renderRecord({ id: recordId, ...fields });
  }
  return files;
}

/** Returns the fields of an open task, which the given fields replace or extend. */
function task(fields: Record<string, unknown>): Record<string, unknown> {
  return { 'record-type': 'task', kind: 'payment', status: 'open', ...fields };
}

/** Returns the titles of the listed tasks, in order. */
function titles(
  tasks: readonly { readonly record: { readonly fields: Readonly<Record<string, unknown>> } }[],
): unknown[] {
  return tasks.map((entry) => entry.record.fields['title']);
}

// endregion | Helpers
