import { describe, expect, it } from 'vitest';

import { buildCandidate, buildExport, buildPackage, SAMPLE_ENTRIES } from '../../test-utils/portable-index-fixture.ts';
import { formatLocation, searchIndex, type SearchOutcome } from '../search-index.ts';

describe(searchIndex, () => {
  it('finds a package by the name of one of its exports', () => {
    const outcome = search('pick keys');

    expect(outcome.hits[0]?.entry.name).toBe('@williamthorsen/toolbelt.objects');
    expect(outcome.hits[0]?.matchedExports).toStrictEqual(['pickKeys']);
  });

  it('ranks first an entry whose description lacks the query words that its exports contain', () => {
    const outcome = search('convert a thrown value');

    expect(outcome.hits[0]?.entry.name).toBe('@williamthorsen/toolbelt.errors');
    expect(outcome.hits[0]?.matchedWords).toStrictEqual(['convert', 'thrown', 'value']);
    expect(outcome.hits[0]?.isWeak).toBe(false);
  });

  it('matches a base-form query word against its inflected forms in a description', () => {
    const entries = [
      buildCandidate({ name: 'makeTempDir', description: 'Creates a temporary directory and removes it on disposal' }),
      buildCandidate({ name: 'readSettings', description: 'Parsed values of the settings file' }),
    ];

    const outcome = searchIndex(entries, 'create a directory, then remove the parse value', { limit: 10 });

    expect(typeof outcome !== 'string' && outcome.hits.map((hit) => [hit.entry.name, hit.matchedWords])).toStrictEqual([
      ['makeTempDir', ['create', 'directory', 'remove']],
      ['readSettings', ['parse', 'value']],
    ]);
  });

  it('matches a word that ends in a doubled vowel against its plural', () => {
    const entries = [buildCandidate({ name: 'walkFiles', description: 'Walks the directory trees of a workspace' })];

    const outcome = searchIndex(entries, 'directory tree', { limit: 10 });

    expect(typeof outcome !== 'string' && outcome.hits[0]?.matchedWords).toStrictEqual(['directory', 'tree']);
  });

  it('marks as weak every hit of a query without a real match', () => {
    const outcome = search('parse a cron expression');

    expect(outcome.hits.map((hit) => [hit.entry.name, hit.matchedWords, hit.isWeak])).toStrictEqual([
      ['parseArgs', ['parse'], true],
    ]);
    expect(outcome.hasStrongMatch).toBe(false);
  });

  it('does not mark as weak a hit that matches exactly half of the query words', () => {
    const outcome = search('parse dates');

    expect(outcome.hits[0]?.isWeak).toBe(false);
    expect(outcome.hasStrongMatch).toBe(true);
  });

  it('names the matched query words as typed', () => {
    expect(search('toError').hits[0]?.matchedWords).toStrictEqual(['toError']);
  });

  it('keeps the entries of the runtime and the universal ones under a runtime filter', () => {
    const names = search('record download parse', { runtime: 'browser' }).hits.map((hit) => hit.entry.name);

    expect(names).toContain('downloadTextFile');
    expect(names).toContain('isRecord');
    expect(names).not.toContain('parseArgs');
  });

  it('keeps only the entries of the kind under a kind filter', () => {
    const kinds = search('record error', { kind: 'package' }).hits.map((hit) => hit.entry.kind);

    expect(new Set(kinds)).toStrictEqual(new Set(['package']));
  });

  it('scores an entry the same whether or not a filter removes other entries', () => {
    const unfiltered = search('record').hits.find((hit) => hit.entry.name === 'isRecord');
    const filtered = search('record', { kind: 'candidate' }).hits.find((hit) => hit.entry.name === 'isRecord');

    expect(filtered?.score).toBe(unfiltered?.score);
  });

  it('orders hits of equal score by name', () => {
    const entries = [
      buildCandidate({ name: 'beta', description: 'Shared helper text' }),
      buildCandidate({ name: 'alpha', description: 'Shared helper text' }),
    ];

    const outcome = searchIndex(entries, 'shared helper', { limit: 10 });

    expect(typeof outcome !== 'string' && outcome.hits.map((hit) => hit.entry.name)).toStrictEqual(['alpha', 'beta']);
  });

  it('caps the hits at the limit and decides a strong match over the hits within it', () => {
    const entries = [
      buildCandidate({ name: 'parse', description: 'Parses' }),
      buildCandidate({
        name: 'scheduler',
        exports: [
          buildExport(
            'schedule',
            'Runs a job on the schedule that a cron expression names, retrying each failed run after a delay',
          ),
        ],
      }),
    ];

    const capped = searchIndex(entries, 'parse cron expression', { limit: 1 });
    const uncapped = searchIndex(entries, 'parse cron expression', { limit: 10 });

    expect(
      typeof capped !== 'string' && [capped.hits.map((hit) => hit.entry.name), capped.hasStrongMatch],
    ).toStrictEqual([['parse'], false]);
    expect(typeof uncapped !== 'string' && uncapped.hasStrongMatch).toBe(true);
  });

  it('reports a query without a searchable word', () => {
    expect(searchIndex(SAMPLE_ENTRIES, 'of the a', { limit: 10 })).toBe(
      'the query "of the a" contains no searchable word',
    );
  });
});

describe(formatLocation, () => {
  it('formats a package as what to install and a candidate as what to read', () => {
    expect(formatLocation(buildPackage({ name: '@scope/pkg', version: '2.0.0' }))).toBe('@scope/pkg@2.0.0');
    expect(formatLocation(buildCandidate({ name: 'toPosix' }))).toBe('owner/app:src/portable/toPosix.ts@ccccccc');
  });
});

// region | Helpers

/** Searches the sample entries, failing the test when the query cannot be searched. */
function search(query: string, options: { kind?: 'candidate' | 'package'; runtime?: 'browser' } = {}): SearchOutcome {
  const outcome = searchIndex(SAMPLE_ENTRIES, query, { limit: 10, ...options });
  if (typeof outcome === 'string') throw new TypeError(outcome);
  return outcome;
}

// endregion | Helpers
