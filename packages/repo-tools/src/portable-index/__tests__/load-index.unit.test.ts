import fs from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { buildIndex, SAMPLE_ENTRIES } from '../../test-utils/portable-index-fixture.ts';
import type { FetchOutcome, IndexFetcher } from '../index-fetcher.ts';
import { openIndex, type OpenInput } from '../load-index.ts';

const INDEX_TEXT = JSON.stringify(buildIndex(SAMPLE_ENTRIES));

const SOURCE = 'owner/ops:index:portable-index.json';

describe(openIndex, () => {
  it('reads a local index', () => {
    using tree = createTempTree({ 'index.json': INDEX_TEXT });

    const loaded = openIndex(buildInput(tree.dir, { indexFlag: tree.resolve('index.json') }));

    expect('index' in loaded && loaded.index.entries).toHaveLength(SAMPLE_ENTRIES.length);
  });

  it('reports an unreadable local index', () => {
    using tree = createTempTree({});

    const loaded = openIndex(buildInput(tree.dir, { indexFlag: tree.resolve('absent.json') }));

    expect(loaded).toMatchObject({ status: 1 });
    expect('message' in loaded && loaded.message).toMatch(/^cannot read ~\/absent\.json, from --index: /);
  });

  it('reports an index of another schema version and asks for another thor-repo', () => {
    using tree = createTempTree({ 'index.json': JSON.stringify({ ...buildIndex([]), schema: 2 }) });

    expect(openIndex(buildInput(tree.dir, { indexFlag: tree.resolve('index.json') }))).toStrictEqual({
      message: '~/index.json has schema 2, not 1; install the thor-repo version that reads it',
      status: 1,
    });
  });

  it('caches a fetched index with its ETag and sends the ETag on the next run', () => {
    using tree = createTempTree({});
    const fetcher = recordFetches([{ body: INDEX_TEXT, etag: '"v1"', status: 'modified' }, { status: 'unmodified' }]);

    const first = openIndex(buildInput(tree.dir, { fetcher: fetcher.fetch }));
    const second = openIndex(buildInput(tree.dir, { fetcher: fetcher.fetch }));

    expect(fetcher.etags).toStrictEqual([undefined, '"v1"']);
    expect(second).toStrictEqual(first);
    expect('warnings' in second && second.warnings).toStrictEqual([]);
  });

  it('replaces the cached index when the fetch returns a new one', () => {
    using tree = createTempTree({});
    const newer = JSON.stringify(buildIndex(SAMPLE_ENTRIES.slice(0, 1)));
    const fetcher = recordFetches([
      { body: INDEX_TEXT, etag: '"v1"', status: 'modified' },
      { body: newer, etag: '"v2"', status: 'modified' },
    ]);

    openIndex(buildInput(tree.dir, { fetcher: fetcher.fetch }));
    const loaded = openIndex(buildInput(tree.dir, { fetcher: fetcher.fetch }));

    expect('index' in loaded && loaded.index.entries).toHaveLength(1);
  });

  it('falls back to the cached copy with a warning when the fetch fails', () => {
    using tree = createTempTree({});
    const fetcher = recordFetches([{ body: INDEX_TEXT, etag: '"v1"', status: 'modified' }, 'gh: offline']);

    openIndex(buildInput(tree.dir, { fetcher: fetcher.fetch }));
    const loaded = openIndex(buildInput(tree.dir, { fetcher: fetcher.fetch }));

    expect('warnings' in loaded && loaded.warnings).toStrictEqual([
      `cannot fetch ${SOURCE}: gh: offline; using the cached copy compiled at 2026-12-07T00:00:00.000Z`,
    ]);
  });

  it('reports a failed fetch without a cached copy', () => {
    using tree = createTempTree({});

    expect(openIndex(buildInput(tree.dir, { fetcher: recordFetches(['gh: offline']).fetch }))).toStrictEqual({
      message: `cannot fetch ${SOURCE}: gh: offline`,
      status: 1,
    });
  });

  it('fetches without an ETag when the cached copy is invalid', () => {
    using tree = createTempTree({});
    const fetcher = recordFetches([
      { body: INDEX_TEXT, etag: '"v1"', status: 'modified' },
      { body: INDEX_TEXT, etag: '"v1"', status: 'modified' },
    ]);
    openIndex(buildInput(tree.dir, { fetcher: fetcher.fetch }));
    const cacheDir = tree.resolve('.cache/thor-repo');
    const cached = fs.readdirSync(cacheDir).find((name) => name.endsWith('.json')) ?? '';
    fs.writeFileSync(`${cacheDir}/${cached}`, '{');

    openIndex(buildInput(tree.dir, { fetcher: fetcher.fetch }));

    expect(fetcher.etags).toStrictEqual([undefined, undefined]);
  });

  it('caches under XDG_CACHE_HOME when it is set', () => {
    using tree = createTempTree({});
    const fetcher = recordFetches([{ body: INDEX_TEXT, etag: '"v1"', status: 'modified' }]);

    openIndex(
      buildInput(tree.dir, {
        env: { THOR_REPO_PORTABLE_INDEX: SOURCE, XDG_CACHE_HOME: tree.resolve('xdg') },
        fetcher: fetcher.fetch,
      }),
    );

    expect(fs.readdirSync(tree.resolve('xdg/thor-repo'))).toHaveLength(2);
  });

  it('fetches without a cache, with a warning, when no cache directory is known', () => {
    const fetcher = recordFetches([{ body: INDEX_TEXT, etag: '"v1"', status: 'modified' }]);

    const loaded = openIndex({ ...buildInput('/nowhere', { fetcher: fetcher.fetch }), home: '' });

    expect('warnings' in loaded && loaded.warnings).toStrictEqual([
      'HOME and XDG_CACHE_HOME are unset, so the index is not cached',
    ]);
  });
});

// region | Helpers

/** Builds the input of an open in which `home` is the home directory and `SOURCE` is set through the environment. */
function buildInput(home: string, overrides: Partial<OpenInput> = {}): OpenInput {
  return {
    configFlag: undefined,
    cwd: home,
    env: { THOR_REPO_PORTABLE_INDEX: SOURCE },
    fetcher: () => 'not fetched in this test',
    home,
    indexFlag: undefined,
    ...overrides,
  };
}

/** Builds a fetcher that answers each call with the next outcome and records the ETag that each call sent. */
function recordFetches(outcomes: FetchOutcome[]): { etags: Array<string | undefined>; fetch: IndexFetcher } {
  const etags: Array<string | undefined> = [];
  return {
    etags,
    fetch: (_file, etag) => {
      etags.push(etag);
      return outcomes[etags.length - 1] ?? 'no outcome left';
    },
  };
}

// endregion | Helpers
