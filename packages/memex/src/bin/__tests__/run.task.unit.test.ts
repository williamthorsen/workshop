import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const OVERDUE = `records/tasks/pay-rent--${IDS.a}.md`;

const UPCOMING = `records/tasks/file-taxes--${IDS.b}.md`;

const UNDATED = `records/tasks/call-bank--${IDS.c}.md`;

const DONE = `records/tasks/old-errand--${IDS.d}.md`;

const MANIFEST = renderManifest({ 'record-types': { assertion: {}, event: {}, task: {} } });

const CANCELLED = renderTask(IDS.d, 'Old errand', { status: 'cancelled', 'due-at': '2026-01' });

const STORE = {
  'store.yaml': MANIFEST,
  [OVERDUE]: renderTask(IDS.a, 'Pay rent', { 'due-at': '2026-03' }),
  [UPCOMING]: renderTask(IDS.b, 'File taxes', { 'due-at': '2026-04-30', progress: 'in-progress' }),
  [UNDATED]: renderTask(IDS.c, 'Call the bank', {}),
  [DONE]: CANCELLED,
};

const NOW = new Date('2026-04-02T12:00:00Z');

describe('memex task list', () => {
  it('prints the open tasks by due date, marking the overdue ones, with undated tasks last', async () => {
    using tree = createTempTree(STORE);

    await expect(taskList(tree, [])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [
        `2026-03\toverdue\t${OVERDUE}\tPay rent\n`,
        `2026-04-30\t\t${UPCOMING}\tFile taxes\n`,
        `\t\t${UNDATED}\tCall the bank\n`,
      ].join(''),
    });
  });

  it('prints the tasks as JSON, with paths relative to the working directory', async () => {
    using tree = createTempTree(STORE);

    const { exitCode, stdout } = await taskList(tree, ['--json'], 'records');

    expect(exitCode).toBe(0);
    const parsed: unknown = JSON.parse(stdout);
    expect(parsed).toMatchObject({
      tasks: [
        { id: IDS.a, path: `tasks/pay-rent--${IDS.a}.md`, storeId: 'test-store', overdue: true },
        { id: IDS.b, path: `tasks/file-taxes--${IDS.b}.md`, storeId: 'test-store', overdue: false },
        { id: IDS.c, path: `tasks/call-bank--${IDS.c}.md`, storeId: 'test-store', overdue: false },
      ],
    });
    expect(parsed).toMatchObject({ tasks: [{ fields: { title: 'Pay rent', 'due-at': '2026-03' } }, {}, {}] });
  });

  it('prints nothing for a store without open tasks, and an empty list under --json', async () => {
    using tree = createTempTree({ 'store.yaml': MANIFEST, [DONE]: CANCELLED });

    await expect(taskList(tree, [])).resolves.toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
    const { exitCode, stdout } = await taskList(tree, ['--json']);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toStrictEqual({ tasks: [] });
  });

  it('fails with a usage error outside a store', async () => {
    using tree = createTempTree({ 'notes.md': 'Not a store.\n' });

    const { exitCode, stderr, stdout } = await taskList(tree, []);

    expect(exitCode).toBe(2);
    expect(stderr).toContain('run memex task list inside a store');
    expect(stdout).toBe('');
  });

  it('describes the group and its list command in the help', async () => {
    using tree = createTempTree(STORE);

    const { exitCode, stdout } = await runWithBuffers(['task', '--help'], createEffects(tree));

    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/list\s+List the open tasks by due date/);
  });
});

// region | Helpers

/** Returns effects that run in the tree at the given directory, at the fixed moment `NOW`. */
function createEffects(tree: TempTree, cwd = '.'): RunEffects {
  return {
    cwd: () => tree.resolve(cwd),
    now: () => NOW,
    readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
    resolveVersion: () => '0.0.0',
  };
}

/** Renders a task file with the given id and title, open unless the fields say otherwise. */
function renderTask(id: string, title: string, fields: Record<string, unknown>): string {
  return renderRecord({ id, 'record-type': 'task', kind: 'errand', title, status: 'open', ...fields });
}

/** Runs `memex task list` with the given arguments in the tree. */
function taskList(tree: TempTree, args: readonly string[], cwd = '.'): Promise<BufferedRun> {
  return runWithBuffers(['task', 'list', ...args], createEffects(tree, cwd));
}

// endregion | Helpers
