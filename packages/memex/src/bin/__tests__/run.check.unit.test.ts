import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';
import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const VALID = `records/a--${IDS.a}.md`;

const INVALID = `records/b--${IDS.b}.md`;

describe('memex store check', () => {
  it('passes a valid store and names it in the summary', async () => {
    using tree = createTempTree(storeFiles('valid'));

    await expect(check(tree, ['.'], 'valid')).resolves.toStrictEqual({
      exitCode: 0,
      stderr: 'memex store check: .: 0 errors, 0 warnings\n',
      stdout: '',
    });
  });

  it('runs under its deprecated name, memex check, with a warning on stderr', async () => {
    using tree = createTempTree(storeFiles('valid'));

    await expect(check(tree, ['.'], 'valid', ['check'])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: 'memex check is deprecated; use memex store check\nmemex store check: .: 0 errors, 0 warnings\n',
      stdout: '',
    });
  });

  it('prints each finding by its file and fails when one is an error', async () => {
    using tree = createTempTree(storeFiles('store', { [INVALID]: renderRecord({ id: IDS.b, 'created-at': 'soon' }) }));

    const { exitCode, stderr, stdout } = await check(tree, ['store']);

    expect(exitCode).toBe(1);
    expect(stdout).toMatch(new RegExp(String.raw`^store/${INVALID}: error schema: .+\n$`));
    expect(stderr).toBe('memex store check: store: 1 error, 0 warnings\n');
  });

  it('names a key of store.yaml that the format does not define', async () => {
    using tree = createTempTree({
      'store.yaml': renderManifest({ 'record-types': { assertion: { slug: false } } }),
    });

    const { exitCode, stdout } = await check(tree, []);

    expect(exitCode).toBe(1);
    expect(stdout).toBe(
      'store.yaml: error schema: /record-types/assertion must NOT have additional properties: slug\n',
    );
  });

  it('prints a warning without failing the run', async () => {
    using tree = createTempTree({
      'store.yaml': renderManifest(),
      [`records/x/same--${IDS.a}.md`]: renderRecord({ id: IDS.a }),
      [`records/y/same--${IDS.b}.md`]: renderRecord({ id: IDS.b }),
    });

    const { exitCode, stderr, stdout } = await check(tree, []);

    expect(exitCode).toBe(0);
    expect(stdout).toContain(`records/x/same--${IDS.a}.md: warning duplicate-slug: `);
    expect(stderr).toBe('memex store check: .: 0 errors, 2 warnings\n');
  });

  it('checks the store that contains the working directory when given no path', async () => {
    using tree = createTempTree(storeFiles('store', { [INVALID]: renderRecord({ id: IDS.b, 'created-at': 'soon' }) }));

    const { exitCode, stdout } = await check(tree, [], 'store/records');

    expect(exitCode).toBe(1);
    expect(stdout).toMatch(new RegExp(String.raw`^\.\./${INVALID}: error schema: `));
  });

  it('resolves a reference into another store that it checks with the first', async () => {
    using tree = createTempTree({
      ...storeFiles('first'),
      'second/store.yaml': renderManifest({ id: 'second' }),
      [`second/records/c--${IDS.c}.md`]: renderRecord({ id: IDS.c, supersedes: `a--${IDS.a}` }),
    });

    await expect(check(tree, ['second'])).resolves.toMatchObject({ exitCode: 1 });
    await expect(check(tree, ['second', 'first'])).resolves.toMatchObject({ exitCode: 0 });
  });

  it('checks a store named twice once', async () => {
    using tree = createTempTree(storeFiles('store'));

    const { exitCode, stderr } = await check(tree, ['store', 'store/', tree.resolve('store')]);

    expect(exitCode).toBe(0);
    expect(stderr).toBe('memex store check: store: 0 errors, 0 warnings\n');
  });

  it('prints the findings and their counts as one JSON document under --json', async () => {
    using tree = createTempTree(storeFiles('store', { [INVALID]: renderRecord({ id: IDS.b, 'created-at': 'soon' }) }));

    const { exitCode, stderr, stdout } = await check(tree, ['store', '--json']);

    expect(exitCode).toBe(1);
    expect(stderr).toBe('');
    expect(JSON.parse(stdout)).toStrictEqual({
      findings: [
        expect.objectContaining({
          code: 'schema',
          severity: 'error',
          path: INVALID,
          storeId: 'store',
          store: 'store',
        }),
      ],
      errors: 1,
      warnings: 0,
    });
  });

  it('exits 1 with the reason when a store cannot be read, printing nothing on stdout', async () => {
    using tree = createTempTree({ 'store/store.yaml': 'id: [unclosed\n' });

    const { exitCode, stderr, stdout } = await check(tree, ['store', '--json']);

    expect(exitCode).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^memex store check: store\.yaml is not valid YAML/);
  });

  it.each([
    ['a directory without a store', ['empty'], /empty does not contain store\.yaml/],
    ['a path that does not exist', ['absent'], /absent: no such directory/],
    ['a file', ['empty/file.txt'], /empty\/file\.txt is not a directory/],
    ['--staged with --tree', ['--staged', '--tree', 'HEAD', 'empty'], /--staged and --tree cannot be combined/],
  ])('rejects %s as a usage error', async (_case, args, message) => {
    using tree = createTempTree({ 'empty/file.txt': '' });

    const { exitCode, stderr, stdout } = await check(tree, [...args, '--json']);

    expect(exitCode).toBe(2);
    expect(stdout).toBe('');
    expect(stderr).toMatch(message);
  });

  it('rejects a run outside any store as a usage error', async () => {
    using tree = createTempTree({ 'empty/file.txt': '' });

    const { exitCode, stderr } = await check(tree, [], 'empty');

    expect(exitCode).toBe(2);
    expect(stderr).toMatch(
      /nor any directory above it contains store\.yaml; run memex store check inside a store, or pass a store's directory/,
    );
  });
});

// region | Helpers

/**
 * Runs `memex store check`, or the command that names it, with the given arguments from a directory of the tree, by
 * default its root.
 */
function check(
  tree: TempTree,
  args: readonly string[],
  cwd = '.',
  command: readonly string[] = ['store', 'check'],
): Promise<BufferedRun> {
  const effects: RunEffects = {
    cwd: () => tree.resolve(cwd),
    now: () => new Date('2026-01-01T00:00:00Z'),
    readStdin: () => Promise.reject(new Error('Unexpected stdin read')),
    resolveVersion: () => '0.0.0',
  };
  return runWithBuffers([...command, ...args], effects);
}

/** Returns the files of a valid store at the given directory of a tree, with any extra records. */
function storeFiles(dir: string, extra: Record<string, string> = {}): Record<string, string> {
  const files = { 'store.yaml': renderManifest({ id: dir }), [VALID]: renderRecord({ id: IDS.a }), ...extra };
  return Object.fromEntries(Object.entries(files).map(([file, content]) => [`${dir}/${file}`, content]));
}

// endregion | Helpers
