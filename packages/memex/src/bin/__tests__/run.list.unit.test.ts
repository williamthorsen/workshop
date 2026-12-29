import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const PERSON = `records/people/jane-doe--${IDS.a}.md`;

const FACT = `records/facts/a-fact--${IDS.b}.md`;

const TAGGED = `records/facts/another-fact--${IDS.c}.md`;

const STORE = {
  'store.yaml': renderManifest(),
  [PERSON]: renderRecord({ id: IDS.a, 'record-type': 'entity', kind: 'person', title: 'Jane Doe' }),
  [FACT]: renderRecord({ id: IDS.b, title: 'A fact', tags: ['tax'] }),
  [TAGGED]: renderRecord({ id: IDS.c, title: 'Another fact', tags: ['tax', '2026'] }),
};

describe('memex record list', () => {
  it('prints every record by path and title, ordered by path', async () => {
    using tree = createTempTree(STORE);

    await expect(list(tree, [])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: `${FACT}\tA fact\n${TAGGED}\tAnother fact\n${PERSON}\tJane Doe\n`,
    });
  });

  it('narrows by record type and kind', async () => {
    using tree = createTempTree(STORE);

    const { stdout } = await list(tree, ['--record-type', 'entity', '--kind', 'person']);

    expect(stdout).toBe(`${PERSON}\tJane Doe\n`);
  });

  it('keeps the records that have every tag given', async () => {
    using tree = createTempTree(STORE);

    const { stdout } = await list(tree, ['--tag', 'tax', '--tag', '2026']);

    expect(stdout).toBe(`${TAGGED}\tAnother fact\n`);
  });

  it('prints the records as JSON without their bodies, with paths relative to the working directory', async () => {
    using tree = createTempTree(STORE);

    const { exitCode, stdout } = await list(tree, ['--kind', 'person', '--json'], 'records');

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toStrictEqual({
      records: [
        {
          id: IDS.a,
          path: `people/jane-doe--${IDS.a}.md`,
          storeId: 'test-store',
          fields: { 'record-type': 'entity', title: 'Jane Doe', 'created-at': '2026-01-01', id: IDS.a, kind: 'person' },
        },
      ],
    });
  });

  it('prints nothing and succeeds when no record matches', async () => {
    using tree = createTempTree(STORE);

    await expect(list(tree, ['--kind', 'company'])).resolves.toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
  });
});

// region | Helpers

function list(tree: TempTree, args: readonly string[], cwd = '.'): Promise<BufferedRun> {
  const effects: RunEffects = {
    cwd: () => tree.resolve(cwd),
    now: () => new Date('2026-01-01T00:00:00Z'),
    readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
    resolveVersion: () => '0.0.0',
  };
  return runWithBuffers(['record', 'list', ...args], effects);
}

// endregion | Helpers
