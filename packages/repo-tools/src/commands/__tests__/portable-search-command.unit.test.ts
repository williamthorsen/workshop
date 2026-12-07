import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { buildIndex, SAMPLE_ENTRIES } from '../../test-utils/portable-index-fixture.ts';
import { runCaptured } from '../test-utils/run-captured.ts';

const INDEX = JSON.stringify(buildIndex(SAMPLE_ENTRIES));

describe('portable search', () => {
  it('prints ranked results with their location, description, matched exports, and matched words', async () => {
    const result = await search(['pick', 'keys']);

    expect(result.status).toBe(0);
    expect(result.stdout.split('\n')).toStrictEqual([
      '  8.55  package   @williamthorsen/toolbelt.objects  [universal]  @williamthorsen/toolbelt.objects@5.0.0',
      '        Utilities for plain objects',
      '        exports: pickKeys',
      '        matched: pick, keys (2 of 2)',
    ]);
  });

  it('marks weak results and says that nothing matched strongly', async () => {
    const result = await search(['parse', 'a', 'cron', 'expression']);

    expect(result.stdout.split('\n')).toStrictEqual([
      '  1.49  candidate parseArgs  [node]  owner/cli:src/portable/parseArgs.ts@ccccccc  (weak)',
      '        Parses command-line arguments',
      '        exports: parseArgs',
      '        matched: parse (1 of 3)',
      'no entry matched at least half of the query words',
    ]);
  });

  it('reports a query without any match and exits 0', async () => {
    const result = await search(['thumbnail']);

    expect([result.status, result.stdout]).toStrictEqual([0, 'no entry matched "thumbnail"']);
  });

  it('narrows the results by runtime and kind', async () => {
    const browser = await search(['record', 'download', 'parse', '--runtime', 'browser', '--json']);
    const packages = await search(['record', 'error', '--kind', 'package', '--json']);

    expect(readNames(browser.stdout)).toStrictEqual([
      'downloadTextFile',
      'isRecord',
      '@williamthorsen/toolbelt.objects',
    ]);
    expect(readNames(packages.stdout)).toStrictEqual([
      '@williamthorsen/toolbelt.errors',
      '@williamthorsen/toolbelt.objects',
    ]);
  });

  it('caps the results at --limit', async () => {
    expect(readNames((await search(['record', '--limit', '1', '--json'])).stdout)).toHaveLength(1);
  });

  it('prints the result as JSON', async () => {
    const result = await search(['toError', '--json']);

    expect(JSON.parse(result.stdout)).toStrictEqual({
      hasStrongMatch: true,
      query: 'toError',
      results: [
        {
          description: 'Error helpers',
          isWeak: false,
          kind: 'package',
          location: '@williamthorsen/toolbelt.errors@2.1.0',
          matchedExports: ['toError', 'describeError'],
          matchedWords: ['toError'],
          name: '@williamthorsen/toolbelt.errors',
          runtime: 'universal',
          score: expect.any(Number),
          version: '2.1.0',
        },
      ],
      words: ['toError'],
    });
  });

  it.each([
    [['--limit', '0'], 'Invalid value for --limit'],
    [['--runtime', 'deno'], '--runtime'],
    [['--kind', 'module'], '--kind'],
  ])('rejects %j as a usage error', async (flags, message) => {
    const result = await search(['record', ...flags]);

    expect(result.status).toBe(2);
    expect(result.stderr).toContain(message);
  });

  it('rejects a query without a searchable word as a usage error', async () => {
    const result = await search(['of', 'the']);

    expect([result.status, result.stderr]).toStrictEqual([
      2,
      'thor-repo: the query "of the" contains no searchable word',
    ]);
  });

  it('reads the index that the config file names', async () => {
    using tree = createTempTree({
      '.config/thor-repo/config.yaml': 'portableIndex: ~/index.json\n',
      'index.json': INDEX,
    });

    const result = await runCaptured(['portable', 'search', 'pick', '--json'], { env: { HOME: tree.dir } });

    expect(readNames(result.stdout)).toStrictEqual(['@williamthorsen/toolbelt.objects']);
  });

  it('reports that no index is configured', async () => {
    using tree = createTempTree({});

    const result = await runCaptured(['portable', 'search', 'pick'], { env: { HOME: tree.dir } });

    expect([result.status, result.stderr]).toStrictEqual([
      1,
      'thor-repo: no index is configured: pass --index, set THOR_REPO_PORTABLE_INDEX, or set portableIndex in ~/.config/thor-repo/config.yaml',
    ]);
  });

  it('reports a --config path that does not exist as a usage error', async () => {
    using tree = createTempTree({});

    const result = await runCaptured(['portable', 'search', 'pick', '--config', 'absent.yaml'], {
      cwd: tree.dir,
      env: { HOME: tree.dir },
    });

    expect([result.status, result.stderr]).toStrictEqual([2, 'thor-repo: --config absent.yaml: file not found']);
  });

  it('prints the warning of a fallback to the cached index before the results', async () => {
    using tree = createTempTree({});
    const env = { HOME: tree.dir, THOR_REPO_PORTABLE_INDEX: 'owner/ops:index:portable-index.json' };
    await runCaptured(['portable', 'search', 'pick'], {
      env,
      indexFetcher: () => ({ body: INDEX, etag: '"v1"', status: 'modified' }),
    });

    const result = await runCaptured(['portable', 'search', 'pick'], { env, indexFetcher: () => 'gh: offline' });

    expect(result.status).toBe(0);
    expect(result.stderr).toBe(
      'WARN   cannot fetch owner/ops:index:portable-index.json: gh: offline; using the cached copy compiled at 2026-12-07T00:00:00.000Z',
    );
  });
});

// region | Helpers

/** Reads the result names from the JSON that `portable search --json` prints. */
function readNames(stdout: string): unknown {
  const parsed: unknown = JSON.parse(stdout);
  if (typeof parsed !== 'object' || parsed === null || !('results' in parsed) || !Array.isArray(parsed.results)) {
    throw new TypeError('not a search result');
  }
  return parsed.results.map((item: unknown) =>
    typeof item === 'object' && item !== null && 'name' in item ? item.name : undefined,
  );
}

/** Runs `portable search` with the arguments against a sample index. */
async function search(args: string[]): Promise<Awaited<ReturnType<typeof runCaptured>>> {
  using tree = createTempTree({ 'index.json': INDEX });
  return await runCaptured(['portable', 'search', ...args, '--index', tree.resolve('index.json')], {
    env: { HOME: tree.dir },
  });
}

// endregion | Helpers
