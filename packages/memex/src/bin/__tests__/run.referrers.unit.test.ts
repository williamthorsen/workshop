import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const TARGET = `records/old-fact--${IDS.a}.md`;

const SUCCESSOR = `records/new-fact--${IDS.b}.md`;

const LINKER = `records/linking-fact--${IDS.c}.md`;

const STORE = {
  'store.yaml': renderManifest(),
  [TARGET]: renderRecord({ id: IDS.a, title: 'Old fact' }),
  [SUCCESSOR]: renderRecord({ id: IDS.b, title: 'New fact', supersedes: `old-fact--${IDS.a}` }),
  [LINKER]: renderRecord({ id: IDS.c, title: 'Linking fact' }, `See [[old-fact--${IDS.a}]].`),
};

describe('memex record referrers', () => {
  it('prints the records that reference the given one in a field or in a body link', async () => {
    using tree = createTempTree(STORE);

    await expect(referrers(tree, [`old-fact--${IDS.a}`])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: `${LINKER}\tLinking fact\n${SUCCESSOR}\tNew fact\n`,
    });
  });

  it('prints nothing for a record without referrers', async () => {
    using tree = createTempTree(STORE);

    const { exitCode, stdout } = await referrers(tree, [IDS.c, '--json']);

    expect({ exitCode, data: JSON.parse(stdout) }).toStrictEqual({ exitCode: 0, data: { records: [] } });
  });

  it('fails for an id that the store does not contain', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    await expect(referrers(tree, [IDS.a])).resolves.toStrictEqual({
      exitCode: 1,
      stderr: `memex record referrers: the store . does not contain the record ${IDS.a}\n`,
      stdout: '',
    });
  });
});

// region | Helpers

function referrers(tree: TempTree, args: readonly string[]): Promise<BufferedRun> {
  const effects: RunEffects = {
    cwd: () => tree.dir,
    now: () => new Date('2026-01-01T00:00:00Z'),
    readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
    resolveVersion: () => '0.0.0',
  };
  return runWithBuffers(['record', 'referrers', ...args], effects);
}

// endregion | Helpers
