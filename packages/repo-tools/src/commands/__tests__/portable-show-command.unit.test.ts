import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { buildCandidate, buildIndex, SAMPLE_ENTRIES } from '../../test-utils/portable-index-fixture.ts';
import { runCaptured } from '../test-utils/run-captured.ts';

const ENTRIES = [...SAMPLE_ENTRIES, buildCandidate({ name: 'isRecord', repository: 'owner/api' })];

describe('portable show', () => {
  it('prints a package record by its scoped name', async () => {
    const result = await show(['@williamthorsen/toolbelt.errors']);

    expect(result.status).toBe(0);
    expect(result.stdout.split('\n')).toStrictEqual([
      'name:             @williamthorsen/toolbelt.errors',
      'kind:             package',
      'version:          2.1.0',
      'runtime:          universal',
      `source:           owner/toolbelt:packages/toolbelt.errors@${'p'.repeat(40)} (public)`,
      'description:      Error helpers',
      'dependencies:     none',
      'peerDependencies: none',
      'bin:              none',
      'exports:',
      '  function toError',
      '      Converts an unknown thrown value to an Error',
      '  function describeError',
      '      Returns the message of an error',
    ]);
  });

  it('lists the entries of an ambiguous name and exits 1', async () => {
    const result = await show(['isRecord']);

    expect([result.status, result.stderr.split('\n')]).toStrictEqual([
      1,
      [
        'thor-repo: isRecord names 2 entries; name one as repository:path:',
        '  owner/web:src/portable/isRecord.ts (candidate)',
        '  owner/api:src/portable/isRecord.ts (candidate)',
      ],
    ]);
  });

  it('selects one entry of an ambiguous name by repository:path', async () => {
    const result = await show(['owner/api:src/portable/isRecord.ts', '--json']);

    expect(result.status).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      entry: { kind: 'candidate', name: 'isRecord', source: { repository: 'owner/api' } },
    });
  });

  it('reports an unknown name and exits 1', async () => {
    const result = await show(['nothing']);

    expect([result.status, result.stderr]).toStrictEqual([1, 'thor-repo: no entry is named nothing']);
  });
});

// region | Helpers

/** Runs `portable show` with the arguments against a sample index in which `isRecord` names two candidates. */
async function show(args: string[]): Promise<Awaited<ReturnType<typeof runCaptured>>> {
  using tree = createTempTree({ 'index.json': JSON.stringify(buildIndex(ENTRIES)) });
  return await runCaptured(['portable', 'show', ...args, '--index', tree.resolve('index.json')], {
    env: { HOME: tree.dir },
  });
}

// endregion | Helpers
