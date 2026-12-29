import fs from 'node:fs';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const REQUIRED = ['--title', 'Notes', '--scope', 'What I know.'];

describe('memex store init', () => {
  it('prints the path of the manifest that it writes, which memex store check then passes', async () => {
    using tree = createTempTree({});
    fs.mkdirSync(tree.resolve('notes'));

    const init = await runIn(tree, ['store', 'init', 'notes', ...REQUIRED]);

    expect(init).toStrictEqual({ exitCode: 0, stderr: '', stdout: 'notes/store.yaml\n' });
    const check = await runIn(tree, ['store', 'check', 'notes']);
    expect(check.exitCode).toBe(0);
    expect(check.stdout).toBe('');
  });

  it('prints the path and the manifest as JSON', async () => {
    using tree = createTempTree({});

    const { exitCode, stdout } = await runIn(tree, ['store', 'init', '--id', 'notes', ...REQUIRED, '--json']);

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toStrictEqual({
      path: 'store.yaml',
      manifest: {
        'spec-version': 1,
        id: 'notes',
        title: 'Notes',
        scope: 'What I know.',
        visibility: 'private',
        'record-types': { entity: {}, event: {}, document: {}, assertion: {}, task: {} },
      },
    });
  });

  it('prints the findings of a refused write on stderr and fails', async () => {
    using tree = createTempTree({});

    const { exitCode, stderr, stdout } = await runIn(tree, [
      'store',
      'init',
      '--id',
      'notes',
      ...REQUIRED,
      '--visibility',
      'x',
    ]);

    expect({ exitCode, stdout }).toStrictEqual({ exitCode: 1, stdout: '' });
    expect(stderr).toMatch(/^store\.yaml: error schema: \/visibility /);
    expect(fs.existsSync(tree.resolve('store.yaml'))).toBe(false);
  });

  it('prints the findings of a refused write as JSON', async () => {
    using tree = createTempTree({});

    const { exitCode, stdout } = await runIn(tree, ['store', 'init', '--id', 'Notes', ...REQUIRED, '--json']);

    expect(exitCode).toBe(1);
    expect(JSON.parse(stdout)).toStrictEqual({
      findings: [expect.objectContaining({ code: 'schema', path: 'store.yaml', store: '.' })],
    });
  });

  it('fails with a usage error in a directory that already contains store.yaml', async () => {
    using tree = createTempTree({ 'store.yaml': 'id: existing\n' });

    const { exitCode, stderr } = await runIn(tree, ['store', 'init', ...REQUIRED]);

    expect(exitCode).toBe(2);
    expect(stderr).toContain('store.yaml already exists');
  });

  it('describes the defaults in its help', async () => {
    using tree = createTempTree({});

    const { exitCode, stdout } = await runIn(tree, ['store', 'init', '--help']);

    expect(exitCode).toBe(0);
    expect(stdout).toContain('--types');
    expect(stdout).toContain('entity,event,document,assertion,task');
    expect(stdout).not.toContain('deadline');
    expect(stdout).toContain('memex store init --title');
  });
});

// region | Helpers

/** Runs the CLI from the tree's root, with stdin refused. */
function runIn(tree: TempTree, args: readonly string[]): Promise<BufferedRun> {
  const effects: RunEffects = {
    cwd: () => tree.dir,
    now: () => new Date('2026-01-01T00:00:00Z'),
    readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
    resolveVersion: () => '0.0.0',
  };
  return runWithBuffers(args, effects);
}

// endregion | Helpers
