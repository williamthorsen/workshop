import assert from 'node:assert';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import {
  findPathClaimant,
  parseRegistry,
  readEntryFields,
  readRegistry,
  type Registry,
  selectEntries,
} from '../registry.ts';
import { entry, FIXTURE, GITHUB_FIXTURE, parse } from '../test-utils/registry-fixtures.ts';
import {
  listChangedTiers,
  recordMove,
  resolveMoveTier,
  serializeRegistry,
  writeGitHubFields,
  writeStack,
} from '../write-registry.ts';

describe(parseRegistry, () => {
  it('reads each entry with its tags and stack', () => {
    const registry = parse(FIXTURE);
    expect(
      registry.entries.map(({ name, path, repo, stack, tags }) => ({ name, path, repo, stack, tags })),
    ).toStrictEqual([
      { name: 'alpha', path: '~/repos/alpha', repo: 'owner/alpha', stack: [], tags: ['live', 'vault'] },
      { name: 'beta', path: '~/repos/beta', repo: 'owner/beta', stack: ['nextjs', 'react'], tags: [] },
      { name: 'gamma', path: '~/repos/gamma', repo: 'owner/gamma', stack: ['supabase'], tags: ['live'] },
    ]);
  });

  it('reads an entry without a path, leaving the refusal to the caller that selects it', () => {
    expect(parse('repos:\n  - name: pathless\n').entries[0]?.path).toBeUndefined();
  });

  it('reads visibility and runner when present', () => {
    const registry = parse(GITHUB_FIXTURE);
    expect(registry.entries.map(({ runner, visibility }) => ({ runner, visibility }))).toStrictEqual([
      { runner: undefined, visibility: 'public' },
      { runner: 'imac2', visibility: 'private' },
    ]);
  });

  it('reads a registry without entries', () => {
    expect(parse('repos:\n').entries).toStrictEqual([]);
  });

  it('reads a prefix when present, leaving it undefined otherwise', () => {
    const registry = parse(
      'repos:\n  - name: alpha\n    prefix: Top\n  - name: beta\n    prefix: T-R_2\n  - name: gamma\n',
    );
    expect(registry.entries.map(({ prefix }) => prefix)).toStrictEqual(['Top', 'T-R_2', undefined]);
  });

  it.each([
    ['that is empty', "''"],
    ['that contains a space', 'T R'],
    ['that contains a tab', '"T\\tR"'],
    ['that contains a period', 'T.R'],
  ])('refuses a prefix %s', (_, value) => {
    expect(parseRegistry(`repos:\n  - path: ~/a\n  - path: ~/b\n    prefix: ${value}\n`)).toBe(
      "entry 2: 'prefix' must be a non-empty string without whitespace or a period",
    );
  });

  it('refuses two prefixes that differ only in case, naming both entries', () => {
    const text =
      'repos:\n  - name: alpha\n    prefix: TR\n  - name: beta\n    prefix: T\n  - path: ~/c\n    prefix: tr\n';
    expect(parseRegistry(text)).toBe("entries 1 (alpha) and 3 declare the same prefix: 'TR' and 'tr'");
  });

  it.each([
    [
      'a tags value that is not a list',
      'repos:\n  - path: ~/a\n    tags: live\n',
      "entry 1: 'tags' is not a list of strings",
    ],
    [
      'a stack list holding a number',
      'repos:\n  - path: ~/a\n    stack: [1]\n',
      "entry 1: 'stack' is not a list of strings",
    ],
    ['a path that is not a string', 'repos:\n  - path: [a]\n', "entry 1: 'path' is not a string"],
    ['a runner that is not a string', 'repos:\n  - path: ~/a\n    runner: [a]\n', "entry 1: 'runner' is not a string"],
    ['a prefix that is not a string', 'repos:\n  - path: ~/a\n    prefix: 42\n', "entry 1: 'prefix' is not a string"],
    ['an entry that is not a mapping', 'repos:\n  - ~/a\n', 'entry 1 is not a mapping'],
    ['a repos key that is not a list', 'repos: {}\n', "'repos' is not a list"],
  ])('refuses %s', (_, text, message) => {
    expect(parseRegistry(text)).toBe(message);
  });
});

describe(readRegistry, () => {
  it('names a required registry that it cannot find', () => {
    expect(readRegistry({ file: '/nonexistent/repos.yaml', isRequired: true })).toBe(
      'registry not found: /nonexistent/repos.yaml',
    );
  });

  it('reads a missing optional tier as an empty one', () => {
    const registry = readRegistry(
      { file: '/nonexistent/repos.yaml', isRequired: false },
      { file: '/nonexistent/repos.local.yaml', isRequired: false },
    );
    assert.ok(typeof registry !== 'string');
    expect(registry.entries).toStrictEqual([]);
    expect([registry.tiers.base.isPresent, registry.tiers.local.isPresent]).toStrictEqual([false, false]);
  });

  it('merges the local file over the base file', () => {
    using tree = createTempTree(
      { 'repos.yaml': FIXTURE, 'repos.local.yaml': 'repos:\n  - name: beta\n    path: ~/elsewhere/beta\n' },
      { prefix: 'repo-tools-' },
    );
    const registry = readRegistry(
      { file: tree.resolve('repos.yaml'), isRequired: true },
      { file: tree.resolve('repos.local.yaml'), isRequired: true },
    );
    assert.ok(typeof registry !== 'string');
    expect(entry(registry, 'beta').path).toBe('~/elsewhere/beta');
  });

  it('names the local file when its entry cannot be merged', () => {
    using tree = createTempTree(
      { 'repos.yaml': FIXTURE, 'repos.local.yaml': 'repos:\n  - path: ~/a\n' },
      { prefix: 'repo-tools-' },
    );
    const localFile = tree.resolve('repos.local.yaml');
    expect(
      readRegistry({ file: tree.resolve('repos.yaml'), isRequired: true }, { file: localFile, isRequired: true }),
    ).toBe(`cannot read the registry ${localFile}: entry 1 has no name, by which a local entry matches or adds one`);
  });

  it('names both files when the merged entries repeat a prefix', () => {
    using tree = createTempTree(
      {
        'repos.yaml': 'repos:\n  - name: alpha\n    prefix: A\n',
        'repos.local.yaml': 'repos:\n  - name: beta\n    prefix: a\n',
      },
      { prefix: 'repo-tools-' },
    );
    const [baseFile, localFile] = [tree.resolve('repos.yaml'), tree.resolve('repos.local.yaml')];
    expect(readRegistry({ file: baseFile, isRequired: true }, { file: localFile, isRequired: true })).toBe(
      `cannot read the registry ${baseFile} merged with ${localFile}: entries 1 (alpha) and 2 (beta) declare the same prefix: 'A' and 'a'`,
    );
  });
});

describe('the local tier', () => {
  it('adds an entry with a new name after the base entries', () => {
    const registry = parseTiers(FIXTURE, 'repos:\n  - name: delta\n    path: ~/repos/delta\n');
    expect(names(registry.entries)).toStrictEqual(['alpha', 'beta', 'gamma', 'delta']);
  });

  it('overrides only the keys that a local entry declares, replacing a list whole', () => {
    const registry = parseTiers(FIXTURE, 'repos:\n  - name: alpha\n    path: /mnt/alpha\n    tags: [vault]\n');
    const alpha = entry(registry, 'alpha');
    expect({ path: alpha.path, repo: alpha.repo, tags: alpha.tags }).toStrictEqual({
      path: '/mnt/alpha',
      repo: 'owner/alpha',
      tags: ['vault'],
    });
    expect(readEntryFields(alpha)).toStrictEqual({
      name: 'alpha',
      path: '/mnt/alpha',
      repo: 'owner/alpha',
      tags: ['vault'],
    });
  });

  it('reads a local tier whose repos key is null as empty', () => {
    expect(names(parseTiers(FIXTURE, 'repos:\n').entries)).toStrictEqual(['alpha', 'beta', 'gamma']);
    expect(names(parseTiers(FIXTURE, '# nothing yet\n').entries)).toStrictEqual(['alpha', 'beta', 'gamma']);
  });

  const TWIN_BASE = 'repos:\n  - name: alpha\n  - name: alpha\n';

  it.each([
    [
      'an unnamed entry',
      FIXTURE,
      'repos:\n  - path: ~/a\n',
      'local tier: entry 1 has no name, by which a local entry matches or adds one',
    ],
    [
      'two entries with one name',
      FIXTURE,
      'repos:\n  - name: delta\n  - name: delta\n',
      'local tier: entries 1 and 2 both name delta',
    ],
    [
      'a name that two base entries share',
      TWIN_BASE,
      'repos:\n  - name: alpha\n',
      'local tier: entry 1 (alpha) matches 2 entries of the base',
    ],
    [
      'a malformed entry',
      FIXTURE,
      'repos:\n  - name: alpha\n    tags: live\n',
      "local tier: entry 1: 'tags' is not a list of strings",
    ],
  ])('refuses %s', (_, baseText, localText, message) => {
    expect(parseRegistry(baseText, localText)).toBe(message);
  });

  it('never matches an unnamed base entry', () => {
    const registry = parseTiers('repos:\n  - path: ~/a\n', 'repos:\n  - name: alpha\n    path: ~/b\n');
    expect(registry.entries.map(({ path }) => path)).toStrictEqual(['~/a', '~/b']);
  });

  it('writes a derived field to the base unless the local entry declares it', () => {
    const registry = parseTiers(
      FIXTURE,
      'repos:\n  - name: alpha\n    path: /mnt/alpha\n  - name: beta\n    stack: [vue]\n',
    );
    writeStack(registry, entry(registry, 'alpha'), ['nmr']);
    writeStack(registry, entry(registry, 'beta'), ['nmr']);
    expect(serializeRegistry(registry)).toContain('    tags: [live, vault]\n    stack: [nmr]\n');
    expect(serializeRegistry(registry)).toContain('    stack: [nextjs, react]\n');
    expect(serializeRegistry(registry, 'local')).toBe(
      'repos:\n  - name: alpha\n    path: /mnt/alpha\n  - name: beta\n    stack: [nmr]\n',
    );
  });

  it('writes the fields of a local-only entry to the local tier', () => {
    const registry = parseTiers(FIXTURE, 'repos:\n  - name: delta\n    path: ~/repos/delta\n    repo: owner/delta\n');
    writeGitHubFields(registry, entry(registry, 'delta'), { runner: undefined, visibility: 'private' });
    expect(listChangedTiers(registry)).toStrictEqual(['local']);
    expect(serializeRegistry(registry, 'local')).toContain('    repo: owner/delta\n    visibility: private\n');
  });

  it('removes a key from every tier that declares it, so that the base value does not reappear', () => {
    const declared = 'repos:\n  - name: alpha\n    runner: imac2\n    stack: [nextjs]\n';
    const registry = parseTiers(declared, declared);
    const alpha = entry(registry, 'alpha');
    writeGitHubFields(registry, alpha, { runner: undefined, visibility: undefined });
    writeStack(registry, alpha, []);
    expect(listChangedTiers(registry)).toStrictEqual(['base', 'local']);
    const reparsed = entry(parseTiers(serializeRegistry(registry), serializeRegistry(registry, 'local')), 'alpha');
    expect({ runner: reparsed.runner, stack: reparsed.stack }).toStrictEqual({ runner: undefined, stack: [] });
  });

  it('marks no tier changed by a write that changes nothing', () => {
    const registry = parse(GITHUB_FIXTURE);
    writeGitHubFields(registry, entry(registry, 'beta'), { runner: 'imac2', visibility: 'private' });
    writeStack(registry, entry(registry, 'beta'), ['nmr']);
    writeStack(registry, entry(registry, 'alpha'), []);
    expect(listChangedTiers(registry)).toStrictEqual([]);
  });

  it('records a move in the local tier, seeding formerPaths from the merged list', () => {
    const base = 'repos:\n  - name: alpha\n    path: ~/repos/alpha\n    formerPaths: [~/old/alpha]\n';
    const registry = parseTiers(base, 'repos:\n  - name: alpha\n    path: /mnt/alpha\n');
    const alpha = entry(registry, 'alpha');
    expect(resolveMoveTier(alpha)).toBe('local');
    recordMove(registry, alpha, '/mnt/tools/alpha');
    expect(serializeRegistry(registry)).toBe(base);
    expect(serializeRegistry(registry, 'local')).toBe(
      'repos:\n  - name: alpha\n    path: /mnt/tools/alpha\n    formerPaths: [~/old/alpha, /mnt/alpha]\n',
    );
  });

  it('records a move in the base when the local entry declares neither path nor formerPaths', () => {
    const registry = parseTiers(FIXTURE, 'repos:\n  - name: alpha\n    tags: [vault]\n');
    expect(resolveMoveTier(entry(registry, 'alpha'))).toBe('base');
  });
});

describe('exempt', () => {
  it('reads the exemptions sorted by repo, and reads a missing or null map as empty', () => {
    expect(parse('exempt:\n  owner/zeta: Archived elsewhere.\n  owner/alpha: A fork.\nrepos:\n').exempt).toStrictEqual([
      { reason: 'A fork.', repo: 'owner/alpha' },
      { reason: 'Archived elsewhere.', repo: 'owner/zeta' },
    ]);
    expect(parse('repos:\n').exempt).toStrictEqual([]);
    expect(parse('exempt:\nrepos:\n').exempt).toStrictEqual([]);
  });

  it('adds the local exemptions and replaces a base one for the same repo regardless of case, keeping the local spelling', () => {
    const registry = parseTiers(
      'exempt:\n  Owner/App: Base reason.\n  owner/kept: Kept.\nrepos:\n',
      'exempt:\n  owner/app: Local reason.\n  owner/scratch: Local only.\n',
    );
    expect(registry.exempt).toStrictEqual([
      { reason: 'Local reason.', repo: 'owner/app' },
      { reason: 'Kept.', repo: 'owner/kept' },
      { reason: 'Local only.', repo: 'owner/scratch' },
    ]);
  });

  it.each([
    ['an exempt value that is not a map', 'exempt: [owner/app]\n', "'exempt' is not a map of repos to reasons"],
    ['a key without an owner', 'exempt:\n  app: Why.\n', 'exempt: app is not an owner/name path'],
    ['a key with a third segment', 'exempt:\n  owner/app/x: Why.\n', 'exempt: owner/app/x is not an owner/name path'],
    [
      'a key containing whitespace',
      'exempt:\n  owner/my app: Why.\n',
      'exempt: owner/my app is not an owner/name path',
    ],
    ['a missing reason', 'exempt:\n  owner/app:\n', 'exempt: owner/app does not state a reason'],
    ['a blank reason', "exempt:\n  owner/app: ' '\n", 'exempt: owner/app does not state a reason'],
    ['a reason that is not a string', 'exempt:\n  owner/app: [a]\n', 'exempt: owner/app does not state a reason'],
    [
      'two keys equal regardless of case',
      'exempt:\n  owner/app: One.\n  Owner/App: Two.\n',
      'exempt: owner/app and Owner/App name the same repo',
    ],
  ])('refuses %s', (_, text, message) => {
    expect(parseRegistry(text)).toBe(message);
  });

  it('names the local tier when its exemptions are refused', () => {
    expect(parseRegistry('repos:\n', 'exempt:\n  app: Why.\n')).toBe(
      'local tier: exempt: app is not an owner/name path',
    );
  });

  it('keeps the exemptions when a write rewrites the tier', () => {
    const text = `exempt:\n  owner/old: Kept for reference.\n${FIXTURE}`;
    const registry = parse(text);
    writeStack(registry, entry(registry, 'gamma'), []);
    expect(serializeRegistry(registry)).toContain('exempt:\n  owner/old: Kept for reference.\n');
  });
});

describe(selectEntries, () => {
  it('matches a tag and a stack name exactly, and ANDs them', () => {
    const { entries } = parse(FIXTURE);
    expect(names(selectEntries(entries, {}))).toStrictEqual(['alpha', 'beta', 'gamma']);
    expect(names(selectEntries(entries, { tag: 'live' }))).toStrictEqual(['alpha', 'gamma']);
    expect(names(selectEntries(entries, { tag: 'liv' }))).toStrictEqual([]);
    expect(names(selectEntries(entries, { stack: 'react' }))).toStrictEqual(['beta']);
    expect(names(selectEntries(entries, { stack: 'supabase', tag: 'live' }))).toStrictEqual(['gamma']);
    expect(names(selectEntries(entries, { stack: 'react', tag: 'live' }))).toStrictEqual([]);
  });

  it('matches visibility and runner exactly, and ANDs them with the others', () => {
    const { entries } = parse(GITHUB_FIXTURE);
    expect(names(selectEntries(entries, { visibility: 'public' }))).toStrictEqual(['alpha']);
    expect(names(selectEntries(entries, { runner: 'imac2' }))).toStrictEqual(['beta']);
    expect(names(selectEntries(entries, { runner: 'imac2', visibility: 'public' }))).toStrictEqual([]);
    expect(names(selectEntries(entries, { stack: 'nmr', visibility: 'private' }))).toStrictEqual(['beta']);
  });
});

describe(findPathClaimant, () => {
  const home = '/home/user';
  const registry = parse(`repos:
  - name: alpha
    path: ~/repos/alpha
  - name: unplaced
  - name: beta
    path: /home/user/repos/beta/
`);
  const alpha = entry(registry, 'alpha');

  it('returns the other entry whose path names the target in another spelling', () => {
    expect(findPathClaimant(registry.entries, alpha, '/home/user/repos/beta', home)?.name).toBe('beta');
  });

  it('does not return the entry itself', () => {
    expect(findPathClaimant(registry.entries, alpha, '/home/user/repos/alpha', home)).toBeUndefined();
  });

  it('returns undefined for a target that no entry with a path names', () => {
    expect(findPathClaimant(registry.entries, alpha, '/home/user/repos/unplaced', home)).toBeUndefined();
  });
});

// region | Helpers

/** Returns the names of the given entries. */
function names(entries: readonly { name: string | undefined }[]): (string | undefined)[] {
  return entries.map((candidate) => candidate.name);
}

/** Parses a base tier and a local tier, failing the test when they are refused. */
function parseTiers(text: string, localText: string): Registry {
  const registry = parseRegistry(text, localText);
  if (typeof registry === 'string') assert.fail(registry);
  return registry;
}

// endregion | Helpers
