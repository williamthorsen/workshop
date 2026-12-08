import { describe, expect, it } from 'vitest';

import { buildCandidate, buildExport, buildPackage } from '../../test-utils/portable-index-fixture.ts';
import { REPORT_SECTIONS, reportIndex, type ReportSection } from '../report-index.ts';

const ALL_SECTIONS = new Set<ReportSection>(REPORT_SECTIONS);

describe('reportIndex', () => {
  it('groups candidates of different repositories or packages that share a normalized value export name', () => {
    const entries = [
      buildCandidate({ name: 'isRecord', repository: 'owner/web', exports: [buildExport('isRecord', 'web')] }),
      buildCandidate({ name: 'is-record', repository: 'owner/cli', exports: [buildExport('is_record', 'cli')] }),
      buildCandidate({ name: 'a', repository: 'owner/mono', package: 'a', exports: [buildExport('toError', 'a')] }),
      buildCandidate({ name: 'b', repository: 'owner/mono', package: 'b', exports: [buildExport('toError', 'b')] }),
    ];

    const { duplicates } = reportIndex(entries, new Set(['duplicates']));

    expect(duplicates?.map((group) => [group.name, group.candidates.map((ref) => ref.exportName)])).toStrictEqual([
      ['isrecord', ['is_record', 'isRecord']],
      ['toerror', ['toError', 'toError']],
    ]);
    expect(duplicates?.[0]?.candidates[0]).toStrictEqual({
      exportName: 'is_record',
      kind: 'candidate',
      location: 'owner/cli:src/portable/is-record.ts@ccccccc',
      name: 'is-record',
      repository: 'owner/cli',
    });
  });

  it('does not count type exports, default exports, or two candidates of one package as duplicates', () => {
    const entries = [
      buildCandidate({ name: 'a', repository: 'owner/web', exports: [buildExport('Options', 'a', 'type')] }),
      buildCandidate({ name: 'b', repository: 'owner/cli', exports: [buildExport('Options', 'b', 'type')] }),
      buildCandidate({ name: 'c', repository: 'owner/web', exports: [buildExport('default', 'c', 'const')] }),
      buildCandidate({ name: 'd', repository: 'owner/cli', exports: [buildExport('default', 'd', 'const')] }),
      buildCandidate({ name: 'e', repository: 'owner/web', exports: [buildExport('slugify', 'e')] }),
      buildCandidate({ name: 'f', repository: 'owner/web', exports: [buildExport('slugify', 'f')] }),
    ];

    expect(reportIndex(entries, new Set(['duplicates'])).duplicates).toStrictEqual([]);
  });

  it('reports a candidate that exports a name of a package, apart from its own re-exporting package', () => {
    const entries = [
      buildPackage({ name: 'readyup', repository: 'owner/workshop', exports: [buildExport('readJsonFile', 'r')] }),
      buildPackage({ name: 'nmr-core', version: '2.0.0', exports: [buildExport('readJsonFile', 'n')] }),
      buildCandidate({
        name: 'readJsonFile',
        repository: 'owner/workshop',
        package: 'readyup',
        exports: [buildExport('readJsonFile', 'c')],
      }),
      buildCandidate({
        name: 'own',
        repository: 'owner/workshop',
        package: 'readyup',
        exports: [buildExport('x', 'c')],
      }),
    ];
    const ownOnly = [
      buildPackage({ name: 'readyup', repository: 'owner/workshop', exports: [buildExport('readJsonFile', 'r')] }),
      buildCandidate({
        name: 'readJsonFile',
        repository: 'owner/workshop',
        package: 'readyup',
        exports: [buildExport('readJsonFile', 'c')],
      }),
    ];

    const { packageDuplicates } = reportIndex(entries, new Set(['duplicates']));

    expect(
      packageDuplicates?.map((item) => [item.candidate.name, item.packages.map((ref) => ref.location)]),
    ).toStrictEqual([['readJsonFile', ['nmr-core@2.0.0']]]);
    expect(reportIndex(ownOnly, new Set(['duplicates'])).packageDuplicates).toStrictEqual([]);
  });

  it('lists the value exports without a description of candidates and packages', () => {
    const entries = [
      buildPackage({
        name: 'toolbelt.strings',
        exports: [
          { kind: 'function', name: 'trim' },
          { kind: 'type', name: 'Options' },
          buildExport('pad', 'Pads a string'),
        ],
      }),
      buildCandidate({
        name: 'group',
        exports: [
          { kind: 'const', name: 'OPEN' },
          { kind: 'const', name: 'default' },
        ],
      }),
    ];

    expect(reportIndex(entries, new Set(['missingDescriptions'])).missingDescriptions).toStrictEqual([
      {
        entry: {
          kind: 'candidate',
          location: 'owner/app:src/portable/group.ts@ccccccc',
          name: 'group',
          repository: 'owner/app',
        },
        exports: ['OPEN', 'default'],
      },
      {
        entry: {
          kind: 'package',
          location: 'toolbelt.strings@1.0.0',
          name: 'toolbelt.strings',
          repository: 'owner/toolbelt',
        },
        exports: ['trim'],
      },
    ]);
  });

  it('lists the candidates that import code outside portable/', () => {
    const imports = [{ isTypeOnly: true, specifier: '../schemas.ts' }];
    const entries = [
      buildCandidate({ name: 'clean' }),
      buildCandidate({ name: 'leaky', constraints: { directive: null, repoImports: imports, styling: null } }),
    ];

    expect(reportIndex(entries, new Set(['outsideImports'])).outsideImports).toStrictEqual([
      {
        candidate: {
          kind: 'candidate',
          location: 'owner/app:src/portable/leaky.ts@ccccccc',
          name: 'leaky',
          repository: 'owner/app',
        },
        imports,
      },
    ]);
  });

  it('contains only the selected lists', () => {
    expect(Object.keys(reportIndex([], ALL_SECTIONS))).toStrictEqual([
      'duplicates',
      'packageDuplicates',
      'missingDescriptions',
      'outsideImports',
    ]);
    expect(reportIndex([], new Set(['outsideImports']))).toStrictEqual({ outsideImports: [] });
  });
});
