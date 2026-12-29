import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const FILE = `records/a-fact--${IDS.a}.md`;

const CONTENT = renderRecord({ id: IDS.a, title: 'A fact' }, 'Stated plainly.');

describe('memex record view', () => {
  it('prints the file of the record that a ULID names', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest(), [FILE]: CONTENT });

    await expect(get(tree, [IDS.a])).resolves.toStrictEqual({ exitCode: 0, stderr: '', stdout: CONTENT });
  });

  it('accepts a stem and ignores its slug', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest(), [FILE]: CONTENT });

    const { exitCode, stdout } = await get(tree, [`another-slug--${IDS.a}`]);

    expect({ exitCode, stdout }).toStrictEqual({ exitCode: 0, stdout: CONTENT });
  });

  it('prints the record as JSON, with its path relative to the working directory', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest(), [FILE]: CONTENT });

    const { exitCode, stdout } = await get(tree, [IDS.a, '--json'], 'records');

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      id: IDS.a,
      fields: { title: 'A fact' },
      body: 'Stated plainly.\n',
      path: `a-fact--${IDS.a}.md`,
      storeId: 'test-store',
    });
  });

  it('fails with a message on stderr for an id that the store does not contain', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    await expect(get(tree, [IDS.b, '--json'])).resolves.toStrictEqual({
      exitCode: 1,
      stderr: `memex record view: the store . does not contain the record ${IDS.b}\n`,
      stdout: '',
    });
  });

  it('rejects a bare slug as a usage error', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const { exitCode, stderr } = await get(tree, ['a-fact']);

    expect(exitCode).toBe(2);
    expect(stderr).toContain('a-fact does not name a record; pass its ULID or its filename stem');
  });

  it('refuses to run outside a store', async () => {
    using tree = createTempTree({ 'notes.md': 'Not a store.\n' });

    const { exitCode, stderr } = await get(tree, [IDS.a]);

    expect(exitCode).toBe(2);
    expect(stderr).toContain('run memex record view inside a store');
  });
});

// region | Helpers

function get(tree: TempTree, args: readonly string[], cwd = '.'): Promise<BufferedRun> {
  const effects: RunEffects = {
    cwd: () => tree.resolve(cwd),
    now: () => new Date('2026-01-01T00:00:00Z'),
    readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
    resolveVersion: () => '0.0.0',
  };
  return runWithBuffers(['record', 'view', ...args], effects);
}

// endregion | Helpers
