import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IngestConfigError, parseIngestConfig, readIngestConfig } from '../readIngestConfig.ts';

const FILE = 'ingest/config.yaml';

describe(parseIngestConfig, () => {
  it('reads every key and applies the defaults', () => {
    expect(parseIngestConfig('start: 2026-12-01T00:00:00Z\nbudget: 5\n', FILE)).toStrictEqual({
      start: '2026-12-01T00:00:00Z',
      sources: {},
      budget: 5,
      excludeLabels: [],
      excludeSenders: [],
      readTimeMaxAgeMs: 86_400_000,
    });

    const config = parseIngestConfig(
      [
        'start: 2026-12-01T00:00:00+01:00',
        'sources:',
        '  mail:work:',
        '    start: 2026-11-01T00:00:00Z',
        'budget: 20',
        'exclude-labels: [CATEGORY_PROMOTIONS]',
        'exclude-senders: [news@example.com, "@ads.example"]',
        'read-time-max-age: 12h',
      ].join('\n'),
      FILE,
    );
    expect(config).toMatchObject({
      sources: { 'mail:work': { start: '2026-11-01T00:00:00Z' } },
      excludeLabels: ['CATEGORY_PROMOTIONS'],
      excludeSenders: ['news@example.com', '@ads.example'],
      readTimeMaxAgeMs: 43_200_000,
    });
  });

  it.each([
    [
      'an unknown key',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nbugdet: 6\n',
      '/: must NOT have additional properties (bugdet)',
    ],
    ['a missing budget', 'start: 2026-12-01T00:00:00Z\n', "/: must have required property 'budget'"],
    ['a budget of zero', 'start: 2026-12-01T00:00:00Z\nbudget: 0\n', '/budget: must be >= 1'],
    ['a start without an offset', 'start: 2026-12-01T00:00:00\nbudget: 5\n', '/start: must match format "date-time"'],
    ['an empty label', 'start: 2026-12-01T00:00:00Z\nbudget: 5\nexclude-labels: [""]\n', '/exclude-labels/0'],
    ['a malformed duration', 'start: 2026-12-01T00:00:00Z\nbudget: 5\nread-time-max-age: 1w\n', '/read-time-max-age'],
    [
      'an unknown key under a source',
      'start: 2026-12-01T00:00:00Z\nbudget: 5\nsources:\n  a:\n    from: x\n',
      '/sources/a',
    ],
  ])('rejects %s, naming the path', (_label, text, violation) => {
    expect(() => parseIngestConfig(text, FILE)).toThrow(IngestConfigError);
    expect(() => parseIngestConfig(text, FILE)).toThrow(violation);
  });

  it('rejects text that is not YAML', () => {
    expect(() => parseIngestConfig('start: [', FILE)).toThrow(IngestConfigError);
  });
});

describe(readIngestConfig, () => {
  it('reads the config of the store at the given directory', async () => {
    using tree = createTempTree({ [FILE]: 'start: 2026-12-01T00:00:00Z\nbudget: 3\n' });

    await expect(readIngestConfig(tree.dir)).resolves.toMatchObject({ budget: 3 });
  });

  it('reports a missing config as an IngestConfigError that names the file', async () => {
    using tree = createTempTree({ 'store.yaml': '' });

    await expect(readIngestConfig(tree.dir)).rejects.toThrow(`${tree.dir}/${FILE} is invalid`);
  });
});
