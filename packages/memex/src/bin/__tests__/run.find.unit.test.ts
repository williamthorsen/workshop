import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const COMPANY = `records/example-co--${IDS.a}.md`;

const EVENT = `records/annual-filing--${IDS.b}.md`;

const STORE = {
  'store.yaml': renderManifest(),
  [COMPANY]: renderRecord({
    id: IDS.a,
    'record-type': 'entity',
    kind: 'company',
    title: 'Example Co',
    identifiers: [{ scheme: 'email-domain', value: 'example.com' }],
    contacts: [{ kind: 'email', value: 'info@example.com' }],
  }),
  [EVENT]: renderRecord({
    id: IDS.b,
    'record-type': 'event',
    title: 'Annual filing',
    date: '2026-03-14',
    'external-refs': [
      { system: 'registry', ref: 'AR-2026-004417' },
      { system: 'gmail', kind: 'thread', ref: '18c2f0a' },
    ],
  }),
};

describe('memex record find', () => {
  it('prints the entities with an identifier', async () => {
    using tree = createTempTree(STORE);

    await expect(find(tree, ['--scheme', 'email-domain', '--value', 'example.com'])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: `${COMPANY}\tExample Co\n`,
    });
  });

  it('prints the records with an external ref', async () => {
    using tree = createTempTree(STORE);

    const { exitCode, stdout } = await find(tree, ['--system', 'registry', '--ref', 'AR-2026-004417', '--json']);

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({ records: [{ id: IDS.b, path: EVENT }] });
  });

  it('prints the entities with a contact', async () => {
    using tree = createTempTree(STORE);

    await expect(find(tree, ['--contact', 'email', '--value', 'info@example.com'])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: `${COMPANY}\tExample Co\n`,
    });
  });

  it('narrows an external-ref lookup by --ref-kind', async () => {
    using tree = createTempTree(STORE);

    const matched = await find(tree, ['--system', 'gmail', '--ref', '18c2f0a', '--ref-kind', 'thread']);
    const unmatched = await find(tree, ['--system', 'gmail', '--ref', '18c2f0a', '--ref-kind', 'message']);

    expect(matched).toStrictEqual({ exitCode: 0, stderr: '', stdout: `${EVENT}\tAnnual filing\n` });
    expect(unmatched).toStrictEqual({ exitCode: 0, stderr: '', stdout: '' });
  });

  it('prints nothing and succeeds when no record matches', async () => {
    using tree = createTempTree(STORE);

    await expect(find(tree, ['--system', 'registry', '--ref', 'none'])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: '',
    });
  });

  it.each([
    { args: ['--scheme', 'email-domain'], message: '--scheme and --value go together' },
    { args: ['--ref', 'AR-2026-004417'], message: '--system and --ref go together' },
    { args: ['--contact', 'email'], message: '--contact and --value go together' },
    { args: ['--value', 'example.com'], message: '--value goes with --scheme or --contact' },
    { args: ['--ref-kind', 'thread'], message: '--ref-kind narrows --system with --ref' },
    { args: ['--system', 'gmail', '--ref-kind', 'thread'], message: '--system and --ref go together' },
    { args: ['--scheme', 'a', '--value', 'b', '--system', 'c'], message: 'cannot be combined' },
    { args: ['--contact', 'email', '--value', 'b', '--ref', 'c'], message: 'cannot be combined' },
    { args: ['--scheme', 'a', '--contact', 'email', '--value', 'b'], message: 'an identifier and a contact' },
    { args: [], message: 'nothing to find' },
  ])('rejects $args as a usage error', async ({ args, message }) => {
    using tree = createTempTree(STORE);

    const { exitCode, stderr } = await find(tree, args);

    expect(exitCode).toBe(2);
    expect(stderr).toContain(message);
    expect(stderr).toContain('pass --scheme or --contact with --value, or --system with --ref');
  });
});

// region | Helpers

function find(tree: TempTree, args: readonly string[]): Promise<BufferedRun> {
  const effects: RunEffects = {
    cwd: () => tree.dir,
    now: () => new Date('2026-01-01T00:00:00Z'),
    readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
    resolveVersion: () => '0.0.0',
  };
  return runWithBuffers(['record', 'find', ...args], effects);
}

// endregion | Helpers
