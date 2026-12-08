import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { buildCandidate, buildExport, buildIndex, buildPackage } from '../../test-utils/portable-index-fixture.ts';
import { runCaptured } from '../test-utils/run-captured.ts';

const INDEX = JSON.stringify(
  buildIndex([
    buildPackage({
      name: 'toolbelt.objects',
      exports: [buildExport('isRecord', 'Reports whether a value is a record')],
    }),
    buildCandidate({
      name: 'isRecord',
      repository: 'owner/web',
      exports: [buildExport('isRecord', 'Reports whether a value is a record')],
    }),
    buildCandidate({
      name: 'is-record',
      repository: 'owner/cli',
      exports: [{ kind: 'function', name: 'is_record' }],
      constraints: { directive: null, repoImports: [{ isTypeOnly: true, specifier: '../types.ts' }], styling: null },
    }),
  ]),
);

describe('portable report', () => {
  it('prints all four lists, grouped by repository, without any flag', async () => {
    const result = await report([]);

    expect(result.status).toBe(0);
    expect(result.stdout.split('\n')).toStrictEqual([
      'Duplicates between candidates',
      '  owner/cli',
      '    is_record  owner/cli:src/portable/is-record.ts@ccccccc  also in: owner/web:src/portable/isRecord.ts@ccccccc',
      '  owner/web',
      '    isRecord  owner/web:src/portable/isRecord.ts@ccccccc  also in: owner/cli:src/portable/is-record.ts@ccccccc',
      '',
      'Candidates that duplicate a package',
      '  owner/cli',
      '    is_record  owner/cli:src/portable/is-record.ts@ccccccc  provided by: toolbelt.objects@1.0.0',
      '  owner/web',
      '    isRecord  owner/web:src/portable/isRecord.ts@ccccccc  provided by: toolbelt.objects@1.0.0',
      '',
      'Value exports without a description',
      '  owner/cli',
      '    owner/cli:src/portable/is-record.ts@ccccccc  is_record',
      '',
      'Candidates that import code outside portable/',
      '  owner/cli',
      '    owner/cli:src/portable/is-record.ts@ccccccc  ../types.ts (type)',
    ]);
  });

  it('narrows the report to the lists that the flags select', async () => {
    const outside = await report(['--outside-imports', '--json']);
    const combined = await report(['--duplicates', '--missing-descriptions', '--json']);

    expect(Object.keys(readObject(outside.stdout))).toStrictEqual(['outsideImports']);
    expect(Object.keys(readObject(combined.stdout))).toStrictEqual([
      'duplicates',
      'packageDuplicates',
      'missingDescriptions',
    ]);
  });

  it('says that a selected list is empty', async () => {
    using tree = createTempTree({ 'index.json': JSON.stringify(buildIndex([])) });
    const result = await runCaptured(
      ['portable', 'report', '--missing-descriptions', '--index', tree.resolve('index.json')],
      { env: { HOME: tree.dir } },
    );

    expect([result.status, result.stdout]).toStrictEqual([0, 'Value exports without a description\n  none found']);
  });
});

// region | Helpers

/** Parses the JSON that `portable report --json` prints as an object. */
function readObject(stdout: string): object {
  const parsed: unknown = JSON.parse(stdout);
  if (typeof parsed !== 'object' || parsed === null) throw new TypeError('not a report result');
  return parsed;
}

/** Runs `portable report` with the arguments against a sample index. */
async function report(args: string[]): Promise<Awaited<ReturnType<typeof runCaptured>>> {
  using tree = createTempTree({ 'index.json': INDEX });
  return await runCaptured(['portable', 'report', ...args, '--index', tree.resolve('index.json')], {
    env: { HOME: tree.dir },
  });
}

// endregion | Helpers
