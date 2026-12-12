import assert from 'node:assert';
import fs from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { parseRegistry, readRegistry } from '../registry.ts';
import { entry, FIXTURE, GITHUB_FIXTURE, parse } from '../test-utils/registry-fixtures.ts';
import {
  appendEntry,
  assertWritable,
  listChangedTiers,
  recordMove,
  saveRegistry,
  serializeRegistry,
  writeGitHubFields,
  writeStack,
} from '../write-registry.ts';

// Each line that contains `LONG_STACK` runs past yaml's default line width of 80.
const LONG_STACK = ['docker', 'nextjs', 'nmr', 'playwright', 'postgres', 'react', 'supabase', 'tailwindcss'];

const LONG_FIXTURE = `repos:
  - name: alpha
    path: ~/repos/alpha
    repo: owner/alpha
    note: a plain scalar with spaces that runs past the default line width of the yaml writer
    stack: [${LONG_STACK.join(', ')}]
  - name: beta
    path: ~/repos/beta
    repo: owner/beta
    stack: [nmr]
`;

describe(writeStack, () => {
  it('reproduces an unchanged registry byte for byte', () => {
    expect(serializeRegistry(parse(FIXTURE))).toBe(FIXTURE);
  });

  it('adds a stack as the only change, keeping comments, key order, tags, and flow style', () => {
    const registry = parse(FIXTURE);
    writeStack(registry, entry(registry, 'alpha'), ['nmr', 'react']);
    expect(serializeRegistry(registry)).toBe(
      FIXTURE.replace('    tags: [live, vault]\n', '    tags: [live, vault]\n    stack: [nmr, react]\n'),
    );
  });

  it('replaces a stack in place', () => {
    const registry = parse(FIXTURE);
    writeStack(registry, entry(registry, 'beta'), ['nextjs']);
    expect(serializeRegistry(registry)).toBe(FIXTURE.replace('stack: [nextjs, react]', 'stack: [nextjs]'));
  });

  it('restores the input byte for byte when an added stack is deleted', () => {
    const registry = parse(FIXTURE);
    writeStack(registry, entry(registry, 'alpha'), ['nmr']);
    writeStack(registry, entry(registry, 'alpha'), []);
    expect(serializeRegistry(registry)).toBe(FIXTURE);
  });

  it('removes the key when the detected set is empty', () => {
    const registry = parse(FIXTURE);
    writeStack(registry, entry(registry, 'gamma'), []);
    expect(serializeRegistry(registry)).toBe(FIXTURE.replace('    stack: [supabase]\n', ''));
  });

  it('writes a long stack on one line', () => {
    const registry = parse(FIXTURE);
    writeStack(registry, entry(registry, 'beta'), LONG_STACK);
    expect(serializeRegistry(registry)).toBe(
      FIXTURE.replace('stack: [nextjs, react]', () => `stack: [${LONG_STACK.join(', ')}]`),
    );
  });

  it('leaves an unchanged entry with a long list and a long scalar byte for byte', () => {
    expect(serializeRegistry(parse(LONG_FIXTURE))).toBe(LONG_FIXTURE);
    const registry = parse(LONG_FIXTURE);
    writeStack(registry, entry(registry, 'beta'), ['vue']);
    expect(serializeRegistry(registry)).toBe(LONG_FIXTURE.replace('stack: [nmr]', 'stack: [vue]'));
  });
});

describe(writeGitHubFields, () => {
  it('leaves an entry with equal values byte for byte', () => {
    const registry = parse(GITHUB_FIXTURE);
    writeGitHubFields(registry, entry(registry, 'beta'), { runner: 'imac2', visibility: 'private' });
    expect(serializeRegistry(registry)).toBe(GITHUB_FIXTURE);
  });

  it('places missing keys after repo, runner after visibility', () => {
    const registry = parse(FIXTURE);
    writeGitHubFields(registry, entry(registry, 'beta'), { runner: 'imac2', visibility: 'public' });
    expect(serializeRegistry(registry)).toBe(
      FIXTURE.replace('    repo: owner/beta\n', '    repo: owner/beta\n    visibility: public\n    runner: imac2\n'),
    );
  });

  it('places a missing runner after an existing visibility', () => {
    const registry = parse(GITHUB_FIXTURE);
    writeGitHubFields(registry, entry(registry, 'alpha'), { runner: 'imac2', visibility: 'public' });
    expect(serializeRegistry(registry)).toBe(
      GITHUB_FIXTURE.replace('    visibility: public\n', '    visibility: public\n    runner: imac2\n'),
    );
  });

  it('replaces a value in place and removes an unset runner', () => {
    const registry = parse(GITHUB_FIXTURE);
    const beta = entry(registry, 'beta');
    writeGitHubFields(registry, beta, { runner: undefined, visibility: 'public' });
    expect(serializeRegistry(registry)).toBe(
      GITHUB_FIXTURE.replace('    visibility: private\n    runner: imac2\n', '    visibility: public\n'),
    );
    expect({ runner: beta.runner, visibility: beta.visibility }).toStrictEqual({
      runner: undefined,
      visibility: 'public',
    });
  });
});

describe(appendEntry, () => {
  it('appends an entry with a flow-style stack', () => {
    const registry = parse(FIXTURE);
    appendEntry(registry, { name: 'delta', path: '~/repos/delta', repo: 'owner/delta', stack: ['vue'] });
    expect(serializeRegistry(registry)).toBe(
      `${FIXTURE}  - name: delta\n    path: ~/repos/delta\n    repo: owner/delta\n    stack: [vue]\n`,
    );
  });

  it('appends a long stack on one line', () => {
    const registry = parse('repos:\n');
    appendEntry(registry, { name: 'delta', path: '~/repos/delta', repo: 'owner/delta', stack: LONG_STACK });
    expect(serializeRegistry(registry)).toBe(
      `repos:\n  - name: delta\n    path: ~/repos/delta\n    repo: owner/delta\n    stack: [${LONG_STACK.join(', ')}]\n`,
    );
  });

  it('writes visibility and runner between repo and stack', () => {
    const registry = parse('repos:\n');
    appendEntry(registry, {
      name: 'delta',
      path: '~/repos/delta',
      repo: 'owner/delta',
      runner: 'imac2',
      stack: ['vue'],
      visibility: 'private',
    });
    expect(serializeRegistry(registry)).toBe(
      'repos:\n  - name: delta\n    path: ~/repos/delta\n    repo: owner/delta\n    visibility: private\n    runner: imac2\n    stack: [vue]\n',
    );
  });

  it('omits the stack key when the stack is empty', () => {
    const registry = parse(FIXTURE);
    appendEntry(registry, { name: 'delta', path: '~/repos/delta', repo: 'owner/delta', stack: [] });
    expect(serializeRegistry(registry)).toBe(
      `${FIXTURE}  - name: delta\n    path: ~/repos/delta\n    repo: owner/delta\n`,
    );
  });
});

describe(assertWritable, () => {
  it('judges a missing file by its directory', () => {
    using tree = createTempTree({}, { prefix: 'repo-tools-' });
    const directories: string[] = [];
    const message = assertWritable(
      tree.resolve('repos.local.yaml'),
      (dir) => {
        directories.push(dir);
        return { branch: 'live' };
      },
      '--local-file',
    );
    expect(directories).toStrictEqual([fs.realpathSync(tree.dir)]);
    expect(message).toContain('pass --local-file <branch worktree copy>');
  });

  it('refuses a file whose directory does not exist, naming the reason', () => {
    using tree = createTempTree({}, { prefix: 'repo-tools-' });
    const file = tree.resolve('missing/repos.yaml');
    const message = assertWritable(file, () => ({ branch: 'main' }));
    expect(message).toContain(`cannot resolve ${file}: `);
    expect(message).toContain('ENOENT');
  });

  it("refuses a file whose branch git cannot report, naming git's reason", () => {
    using tree = createTempTree({}, { prefix: 'repo-tools-' });
    const file = tree.write('repos.yaml', FIXTURE);
    const message = assertWritable(file, () => ({ failure: 'cannot run git symbolic-ref: spawn git ENOENT' }));
    expect(message).toContain('cannot tell whether');
    expect(message).toContain('cannot run git symbolic-ref: spawn git ENOENT');
  });

  it('allows a file for which no branch is reported', () => {
    using tree = createTempTree({}, { prefix: 'repo-tools-' });
    expect(assertWritable(tree.write('repos.yaml', FIXTURE), () => ({ branch: undefined }))).toBeUndefined();
  });
});

describe(recordMove, () => {
  it('sets the path and adds formerPaths after it as a flow list', () => {
    const registry = parse(FIXTURE);
    const target = entry(registry, 'alpha');
    recordMove(registry, target, '~/repos/tools/alpha');
    expect(serializeRegistry(registry)).toContain(
      '  - name: alpha\n    path: ~/repos/tools/alpha\n    formerPaths: [~/repos/alpha]\n    repo: owner/alpha\n',
    );
    expect(target.formerPaths).toStrictEqual(['~/repos/alpha']);
  });

  it('appends to an existing list, oldest first, and skips a path that the list contains', () => {
    const registry = parse(FIXTURE);
    const target = entry(registry, 'alpha');
    recordMove(registry, target, '~/repos/b/alpha');
    recordMove(registry, target, '~/repos/c/alpha');
    recordMove(registry, target, '~/repos/alpha');
    recordMove(registry, target, '~/repos/b/alpha');
    expect(serializeRegistry(registry)).toContain(
      'path: ~/repos/b/alpha\n    formerPaths: [~/repos/alpha, ~/repos/b/alpha, ~/repos/c/alpha]\n',
    );
    const reparsed = parse(serializeRegistry(registry)).entries[0];
    expect(reparsed?.formerPaths).toStrictEqual(['~/repos/alpha', '~/repos/b/alpha', '~/repos/c/alpha']);
  });

  it('leaves the other entries byte for byte', () => {
    const registry = parse(FIXTURE);
    const target = entry(registry, 'beta');
    recordMove(registry, target, '~/repos/web/beta');
    const expected = FIXTURE.replace(
      '    path: ~/repos/beta\n',
      '    path: ~/repos/web/beta\n    formerPaths: [~/repos/beta]\n',
    );
    expect(serializeRegistry(registry)).toBe(expected);
  });

  it('reports a formerPaths value that is not a list of strings', () => {
    expect(parseRegistry('repos:\n  - name: alpha\n    formerPaths: 3\n')).toBe(
      "entry 1: 'formerPaths' is not a list of strings",
    );
  });
});

describe(saveRegistry, () => {
  it('writes through a symlink to its target, leaving the link in place', () => {
    using tree = createTempTree({}, { prefix: 'repo-tools-' });
    const { dir } = tree;
    const target = tree.write('real/repos.yaml', FIXTURE);
    const link = `${dir}/repos.yaml`;
    fs.symlinkSync(target, link);
    const registry = parse(FIXTURE);
    writeStack(registry, entry(registry, 'gamma'), []);
    saveRegistry(registry, { base: link });
    expect(fs.lstatSync(link).isSymbolicLink()).toBe(true);
    expect(fs.readFileSync(target, 'utf8')).not.toContain('supabase');
    expect(fs.readdirSync(`${dir}/real`)).toStrictEqual(['repos.yaml']);
  });

  it('creates a missing tier file and leaves an unchanged tier untouched', () => {
    using tree = createTempTree({ 'repos.yaml': FIXTURE }, { prefix: 'repo-tools-' });
    const registry = readRegistry(
      { file: tree.resolve('repos.yaml'), isRequired: true },
      { file: tree.resolve('repos.local.yaml'), isRequired: false },
    );
    assert.ok(typeof registry !== 'string');
    appendEntry(registry, { name: 'delta', path: '~/repos/delta', repo: undefined, stack: [] }, 'local');
    const before = fs.statSync(tree.resolve('repos.yaml')).mtimeMs;
    saveRegistry(registry);
    expect(tree.read('repos.local.yaml')).toBe('repos:\n  - name: delta\n    path: ~/repos/delta\n');
    expect(fs.statSync(tree.resolve('repos.yaml')).mtimeMs).toBe(before);
    expect(listChangedTiers(registry)).toStrictEqual([]);
  });
});
