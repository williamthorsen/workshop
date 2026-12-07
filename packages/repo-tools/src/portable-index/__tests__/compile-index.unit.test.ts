import ts from 'typescript';
import { describe, expect, it } from 'vitest';

import { compileIndex, parsePortableIndex } from '../compile-index.ts';
import type { PortableIndex } from '../index-schema.ts';
import { buildFakePortableSource, type FakeRepository } from '../test-utils/fake-portable-source.ts';

const NOW = new Date('2026-12-07T12:00:00Z');

const APP: FakeRepository = {
  commit: 'a'.repeat(40),
  files: {
    'package.json': JSON.stringify({ name: 'app', private: true, dependencies: {} }),
    'src/portable/toError.ts':
      '/** Converts a value to an Error. */\nexport const toError = (value: unknown) => new Error(String(value));',
  },
};

const TOOLS: FakeRepository = {
  commit: 'b'.repeat(40),
  files: {
    'package.json': JSON.stringify({ name: '@owner/tools', version: '1.0.0', exports: './src/index.ts' }),
    'src/index.ts': '/** Adds. */\nexport function add(a: number, b: number): number { return a + b; }',
  },
  visibility: 'private',
};

describe(compileIndex, () => {
  it('compiles every repository from an absent index', () => {
    const source = buildFakePortableSource({ 'owner/app': APP, 'owner/tools': TOOLS });

    const output = compileIndex({
      now: () => NOW,
      previous: undefined,
      repositories: ['owner/tools', 'owner/app'],
      source,
      ts,
    });

    expect(output.isChanged).toBe(true);
    expect(output.index).toMatchObject({
      compiledAt: '2026-12-07T12:00:00.000Z',
      repositories: [
        { commit: APP.commit, repository: 'owner/app' },
        { commit: TOOLS.commit, repository: 'owner/tools' },
      ],
      schema: 1,
    });
    expect(output.index.entries.map((entry) => [entry.kind, entry.name, entry.source.visibility])).toStrictEqual([
      ['candidate', 'toError', 'public'],
      ['package', '@owner/tools', 'private'],
    ]);
    expect(output.outcomes.map((outcome) => [outcome.repository, outcome.status, outcome.added])).toStrictEqual([
      ['owner/app', 'added', ['toError']],
      ['owner/tools', 'added', ['@owner/tools']],
    ]);
  });

  it('does not read a repository whose head is the recorded commit, and keeps compiledAt when nothing changed', () => {
    const previous = compileFresh();
    const source = buildFakePortableSource({ 'owner/app': APP, 'owner/tools': TOOLS });

    const output = compileIndex({
      now: () => new Date(),
      previous,
      repositories: ['owner/app', 'owner/tools'],
      source,
      ts,
    });

    expect(source.extracted).toStrictEqual([]);
    expect(output.isChanged).toBe(false);
    expect(output.index).toStrictEqual(previous);
    expect(output.outcomes.every((outcome) => outcome.status === 'unchanged')).toBe(true);
  });

  it("replaces a changed repository's entries and names what differs", () => {
    const previous = compileFresh();
    const changedApp: FakeRepository = {
      commit: 'c'.repeat(40),
      files: {
        ...APP.files,
        'src/portable/toError.ts':
          '/** Converts any value to an Error. */\nexport const toError = (value: unknown) => new Error(String(value));',
        'src/portable/clamp.ts': 'export const clamp = (n: number) => n;',
      },
    };
    const source = buildFakePortableSource({ 'owner/app': changedApp, 'owner/tools': TOOLS });

    const output = compileIndex({ now: () => NOW, previous, repositories: ['owner/app', 'owner/tools'], source, ts });

    expect(source.extracted).toStrictEqual(['owner/app']);
    expect(output.outcomes[0]).toStrictEqual({
      added: ['clamp'],
      changed: ['toError'],
      commit: changedApp.commit,
      previousCommit: APP.commit,
      removed: [],
      repository: 'owner/app',
      status: 'changed',
    });
    expect(output.index.repositories[0]).toStrictEqual({ commit: changedApp.commit, repository: 'owner/app' });
  });

  it('drops the entries of a repository that left the registry', () => {
    const previous = compileFresh();
    const source = buildFakePortableSource({ 'owner/app': APP });

    const output = compileIndex({ now: () => NOW, previous, repositories: ['owner/app'], source, ts });

    expect(output.index.entries.map((entry) => entry.name)).toStrictEqual(['toError']);
    expect(output.outcomes[1]).toMatchObject({
      removed: ['@owner/tools'],
      repository: 'owner/tools',
      status: 'removed',
    });
  });

  it('keeps the entries and commit of a repository that cannot be read', () => {
    const previous = compileFresh();
    const source = buildFakePortableSource({
      'owner/app': 'HTTP 502',
      'owner/tools': { ...TOOLS, commit: 'd'.repeat(40), files: {} },
    });

    const output = compileIndex({
      now: () => NOW,
      previous,
      repositories: ['owner/app', 'owner/new', 'owner/tools'],
      source,
      ts,
    });

    expect(output.index.repositories.map((entry) => entry.repository)).toStrictEqual(['owner/app', 'owner/tools']);
    expect(output.index.entries.map((entry) => entry.name)).toStrictEqual(['toError']);
    expect(output.outcomes.map((outcome) => [outcome.repository, outcome.status, outcome.reason])).toStrictEqual([
      ['owner/app', 'failed', 'HTTP 502'],
      ['owner/new', 'failed', 'not found on GitHub'],
      ['owner/tools', 'changed', undefined],
    ]);
  });
});

describe(parsePortableIndex, () => {
  it('reads an index that it wrote', () => {
    const index = compileFresh();

    expect(parsePortableIndex(JSON.stringify(index))).toStrictEqual(index);
  });

  it('reports text that is not an index of this schema', () => {
    expect(parsePortableIndex('{')).toMatch(/^is not valid JSON/);
    expect(parsePortableIndex('{"schema":2}')).toBe('has schema 2, not 1');
    expect(parsePortableIndex('{"schema":1,"compiledAt":"x","repositories":[],"entries":[{}]}')).toBe(
      'contains a repository or an entry of an unexpected shape',
    );
  });
});

// region | Helpers

/** Compiles both fixture repositories from scratch. */
function compileFresh(): PortableIndex {
  const source = buildFakePortableSource({ 'owner/app': APP, 'owner/tools': TOOLS });
  return compileIndex({ now: () => NOW, previous: undefined, repositories: ['owner/app', 'owner/tools'], source, ts })
    .index;
}

// endregion | Helpers
