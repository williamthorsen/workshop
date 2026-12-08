import fs from 'node:fs';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { parseActiveDays, runRmModules } from '../runRmModules.ts';
import { buildThorNodeEffects } from '../test-utils/buildThorNodeEffects.ts';
import { runWithBuffers } from '../test-utils/runWithBuffers.ts';
import type { ThorNodeEffects } from '../thor-node-effects.ts';

const DAY_MS = 24 * 60 * 60 * 1000;
const NOW = Date.parse('2026-10-06T00:00:00Z');
const PROTECT_LIST = 'protect.txt';
const SIZE = String.raw`\d+(?:\.\d)? k?B`;

describe(runRmModules, () => {
  it('deletes every node_modules under the working directory without asking', async () => {
    using tree = createProjects();

    const { exitCode, stderr, stdout } = await runWithBuffers(['rm-modules'], buildEffects(tree, { cwd: 'repos' }));

    expect({ exitCode, stderr }).toStrictEqual({ exitCode: 0, stderr: '' });
    expect(stdout).toMatch(new RegExp(String.raw`\n3 directories totaling ${SIZE} deleted; 0 skipped\n$`));
    expect(listRemaining(tree)).toStrictEqual([]);
  });

  it('resolves the path against the working directory', async () => {
    using tree = createProjects();

    const { stdout } = await runWithBuffers(['rm-modules', 'repos/stale'], buildEffects(tree));

    expect(stdout).toContain(`  ${tree.resolve('repos/stale/node_modules')}\n`);
    expect(listRemaining(tree)).toStrictEqual(['active', 'keep.live']);
  });

  it('lists what it would delete under --dry-run, with sizes and a total, and deletes nothing', async () => {
    using tree = createProjects();

    const { exitCode, stdout } = await runWithBuffers(
      ['rm-modules', 'repos', '--dry-run', '--active-days', '30'],
      buildEffects(tree),
    );

    expect(exitCode).toBe(0);
    const lines = stdout.split('\n');
    expect(lines[0]).toMatch(
      new RegExp(String.raw`^\s*skipped  ${tree.resolve('repos/active/node_modules')} \(active 3 days ago\)$`),
    );
    expect(lines[1]).toMatch(new RegExp(String.raw`^\s*${SIZE}  ${tree.resolve('repos/keep.live/node_modules')}$`));
    expect(lines[4]).toMatch(new RegExp(`^2 directories totaling ${SIZE} would be deleted; 1 skipped$`));
    expect(listRemaining(tree)).toStrictEqual(['active', 'keep.live', 'stale']);
  });

  describe('under --with-lockfile', () => {
    it("deletes the path's own lockfiles and none in its subdirectories", async () => {
      using tree = createProjects();
      tree.write('repos/pnpm-lock.yaml', '');
      tree.write('repos/bun.lockb', '');
      tree.write('repos/stale/yarn.lock', '');

      const { exitCode, stdout } = await runWithBuffers(['rm-modules', 'repos', '--with-lockfile'], buildEffects(tree));

      expect(exitCode).toBe(0);
      expect(stdout).toContain(`lockfile  ${tree.resolve('repos/pnpm-lock.yaml')}\n`);
      expect(stdout).toMatch(/; 0 skipped; 2 lockfiles deleted\n$/);
      expect(tree.exists('repos/pnpm-lock.yaml')).toBe(false);
      expect(tree.exists('repos/bun.lockb')).toBe(false);
      expect(tree.exists('repos/stale/yarn.lock')).toBe(true);
    });

    it('lists the lockfiles under --dry-run and deletes none', async () => {
      using tree = createProjects();
      tree.write('repos/package-lock.json', '');

      const { stdout } = await runWithBuffers(
        ['rm-modules', 'repos', '--with-lockfile', '--dry-run'],
        buildEffects(tree),
      );

      expect(stdout).toMatch(/; 0 skipped; 1 lockfile would be deleted\n$/);
      expect(tree.exists('repos/package-lock.json')).toBe(true);
    });

    it('reports a lockfile that it fails to delete and exits 1', async () => {
      using tree = createTempTree({ 'project/npm-shrinkwrap.json': '' });
      fs.chmodSync(tree.resolve('project'), 0o555);

      const { exitCode, stderr } = await runWithBuffers(
        ['rm-modules', 'project', '--with-lockfile'],
        buildEffects(tree),
      );

      expect(exitCode).toBe(1);
      expect(stderr).toContain(`failed to delete ${tree.resolve('project/npm-shrinkwrap.json')}: `);
    });
  });

  describe('under --protect-list', () => {
    it('keeps each directory that the file matches and names the file', async () => {
      using tree = createProjects();
      tree.write(PROTECT_LIST, '# kept\n~/repos/*.live\n');

      const { stdout } = await runWithBuffers(
        ['rm-modules', 'repos', '--protect-list', PROTECT_LIST],
        buildEffects(tree),
      );

      expect(stdout.split('\n', 1)[0]).toBe(`protect-list: ${tree.resolve(PROTECT_LIST)}`);
      expect(stdout).toContain(`${tree.resolve('repos/keep.live/node_modules')} (protected by ~/repos/*.live)\n`);
      expect(listRemaining(tree)).toStrictEqual(['keep.live']);
    });

    it.each([
      ['through the symlinked path', '~/linked/*.live'],
      ['by its real path', '~/repos/*.live'],
    ])('protects a project that a pattern names %s', async (_, pattern) => {
      using tree = createProjects();
      tree.symlink('linked', tree.resolve('repos'));
      tree.write(PROTECT_LIST, `${pattern}\n`);

      const { stdout } = await runWithBuffers(
        ['rm-modules', 'linked', '--protect-list', PROTECT_LIST, '--dry-run'],
        buildEffects(tree),
      );

      expect(stdout).toContain(`${tree.resolve('linked/keep.live/node_modules')} (protected by ${pattern})`);
    });

    it('protects a project that a pattern names through a symlink, when run from its real path', async () => {
      using tree = createProjects();
      tree.symlink('linked', tree.resolve('repos'));
      tree.write(PROTECT_LIST, '~/linked/*.live\n');

      const { stdout } = await runWithBuffers(
        ['rm-modules', '--protect-list', '../protect.txt'],
        buildEffects(tree, { cwd: 'repos' }),
      );

      expect(stdout).toContain(`${tree.resolve('repos/keep.live/node_modules')} (protected by ~/linked/*.live)`);
      expect(listRemaining(tree)).toStrictEqual(['keep.live']);
    });

    it('rejects a missing file and deletes nothing', async () => {
      using tree = createProjects();
      const missing = tree.resolve('absent.txt');

      const { exitCode, stderr } = await runWithBuffers(
        ['rm-modules', 'repos', '--protect-list', missing],
        buildEffects(tree),
      );

      expect(exitCode).toBe(2);
      expect(stderr).toContain(`Protect-list not found: ${missing}`);
      expect(listRemaining(tree)).toStrictEqual(['active', 'keep.live', 'stale']);
    });
  });

  it('reads no protect-list without --protect-list', async () => {
    using tree = createProjects();
    tree.write('.config/thor-node/protected-node-modules.txt', '~/repos/*.live\n');

    const { stdout } = await runWithBuffers(['rm-modules', 'repos'], buildEffects(tree));

    expect(stdout).not.toContain('protect-list');
    expect(listRemaining(tree)).toStrictEqual([]);
  });

  it('keeps a recently active project under --active-days, and narrows the window with it', async () => {
    using tree = createProjects();

    const wide = await runWithBuffers(['rm-modules', 'repos', '--dry-run', '--active-days', '5'], buildEffects(tree));
    const narrow = await runWithBuffers(['rm-modules', 'repos', '--dry-run', '--active-days', '2'], buildEffects(tree));

    expect(wide.stdout).toContain('(active 3 days ago)');
    expect(narrow.stdout).not.toContain('(active');
  });

  it('keeps a directory that contains files tracked by git, even when the protect-list matches it too', async () => {
    using tree = createProjects();
    tree.write(PROTECT_LIST, '~/repos/*.live\n');
    const tracked = new Set([tree.resolve('repos/keep.live/node_modules'), tree.resolve('repos/stale/node_modules')]);
    const effects = buildEffects(tree, { findTrackedFiles: (dir) => ({ tracked: tracked.has(dir) }) });

    const { exitCode, stdout } = await runWithBuffers(['rm-modules', 'repos', '--protect-list', PROTECT_LIST], effects);

    expect(exitCode).toBe(0);
    expect(stdout).toContain(`${tree.resolve('repos/keep.live/node_modules')} (contains files tracked by git)\n`);
    expect(stdout).toContain(`${tree.resolve('repos/stale/node_modules')} (contains files tracked by git)\n`);
    expect(listRemaining(tree)).toStrictEqual(['keep.live', 'stale']);
  });

  it('keeps a directory that git cannot inspect, warns, and continues with the rest', async () => {
    using tree = createProjects();
    const broken = tree.resolve('repos/stale/node_modules');
    const effects = buildEffects(tree, {
      findTrackedFiles: (dir) => (dir === broken ? { failure: 'git exit 128: dubious ownership' } : { tracked: false }),
    });

    const { exitCode, stderr, stdout } = await runWithBuffers(['rm-modules', 'repos'], effects);

    expect(exitCode).toBe(0);
    expect(stderr).toBe(`warning: cannot read ${broken}: git exit 128: dubious ownership\n`);
    expect(stdout).toContain(`skipped  ${broken} (unreadable)\n`);
    expect(listRemaining(tree)).toStrictEqual(['stale']);
  });

  it('keeps a project whose activity it cannot read, warns, and continues with the rest', async () => {
    using tree = createProjects();
    tree.write('repos/broken/.git', 'gitdir: elsewhere\n');
    tree.write('repos/broken/node_modules/pkg/index.js', 'x');
    fs.chmodSync(tree.resolve('repos/broken/.git'), 0o000);

    const { exitCode, stderr, stdout } = await runWithBuffers(
      ['rm-modules', 'repos', '--active-days', '1'],
      buildEffects(tree),
    );

    expect(exitCode).toBe(0);
    expect(stderr).toContain(`warning: cannot read ${tree.resolve('repos/broken')}: `);
    expect(stdout).toContain(`skipped  ${tree.resolve('repos/broken/node_modules')} (unreadable)\n`);
    expect(listRemaining(tree)).toStrictEqual(['broken']);
  });

  it('reports a failed deletion, continues with the rest, and exits 1', async () => {
    using tree = createProjects();
    tree.mkdir('repos/locked/node_modules/pkg');
    fs.chmodSync(tree.resolve('repos/locked'), 0o555);

    const { exitCode, stderr, stdout } = await runWithBuffers(['rm-modules', 'repos'], buildEffects(tree));

    expect(exitCode).toBe(1);
    expect(stderr).toContain(`failed to delete ${tree.resolve('repos/locked/node_modules')}: `);
    expect(stdout).toMatch(/\n3 directories totaling .* deleted; 0 skipped\n$/);
    expect(listRemaining(tree)).toStrictEqual(['locked']);
  });

  it.each([
    ['is missing', (_tree: TempTree) => {}],
    ['is a file', (tree: TempTree) => tree.write('repos', '')],
  ])('exits 3 when the path %s', async (_, arrange) => {
    using tree = createTempTree({});
    arrange(tree);

    const { exitCode, stderr, stdout } = await runWithBuffers(['rm-modules', 'repos'], buildEffects(tree));

    expect(exitCode).toBe(3);
    expect(stderr).toBe(`${tree.resolve('repos')} is not an existing directory; nothing to delete.\n`);
    expect(stdout).toBe('');
  });

  describe('under --json', () => {
    it('writes the plan as one document, with each entry and why it is kept, and deletes nothing', async () => {
      using tree = createProjects();
      tree.write(PROTECT_LIST, '~/repos/*.live\n');
      tree.write('repos/yarn.lock', '');

      const { exitCode, stderr, stdout } = await runWithBuffers(
        [
          'rm-modules',
          'repos',
          '--json',
          '--dry-run',
          '--with-lockfile',
          '--active-days',
          '30',
          '--protect-list',
          PROTECT_LIST,
        ],
        buildEffects(tree),
      );

      expect({ exitCode, stderr }).toStrictEqual({ exitCode: 0, stderr: '' });
      expect(JSON.parse(stdout)).toStrictEqual({
        activeDays: 30,
        directories: [
          {
            bytes: null,
            lastActivityAt: new Date(NOW - 3 * DAY_MS).toISOString(),
            message: null,
            path: tree.resolve('repos/active/node_modules'),
            pattern: null,
            status: 'active',
          },
          {
            bytes: null,
            lastActivityAt: null,
            message: null,
            path: tree.resolve('repos/keep.live/node_modules'),
            pattern: '~/repos/*.live',
            status: 'protected',
          },
          {
            bytes: expect.any(Number),
            lastActivityAt: null,
            message: null,
            path: tree.resolve('repos/stale/node_modules'),
            pattern: null,
            status: 'candidate',
          },
        ],
        lockfiles: [{ message: null, path: tree.resolve('repos/yarn.lock'), status: 'candidate' }],
        outcome: 'planned',
        path: tree.resolve('repos'),
        protectList: tree.resolve(PROTECT_LIST),
        reason: null,
        warnings: [],
      });
      expect(listRemaining(tree)).toStrictEqual(['active', 'keep.live', 'stale']);
    });

    it('writes null for each option not given, and each deletion and failure, and exits 1', async () => {
      using tree = createProjects();
      tree.mkdir('repos/locked/node_modules/pkg');
      fs.chmodSync(tree.resolve('repos/locked'), 0o555);

      const { exitCode, stderr, stdout } = await runWithBuffers(['rm-modules', 'repos', '--json'], buildEffects(tree));

      expect(exitCode).toBe(1);
      expect(stderr).toContain(`failed to delete ${tree.resolve('repos/locked/node_modules')}: `);
      expect(JSON.parse(stdout)).toMatchObject({
        activeDays: null,
        directories: [
          { status: 'deleted' },
          { status: 'deleted' },
          { message: expect.any(String), path: tree.resolve('repos/locked/node_modules'), status: 'failed' },
          { message: null, path: tree.resolve('repos/stale/node_modules'), status: 'deleted' },
        ],
        lockfiles: null,
        outcome: 'applied',
        protectList: null,
      });
    });

    it('writes a document naming the missing path, keeps the reason on stderr, and exits 3', async () => {
      using tree = createTempTree({});
      const missing = tree.resolve('repos');
      const reason = `${missing} is not an existing directory; nothing to delete.`;

      const { exitCode, stderr, stdout } = await runWithBuffers(['rm-modules', 'repos', '--json'], buildEffects(tree));

      expect({ exitCode, stderr }).toStrictEqual({ exitCode: 3, stderr: `${reason}\n` });
      expect(JSON.parse(stdout)).toStrictEqual({
        activeDays: null,
        directories: [],
        lockfiles: null,
        outcome: 'not-applicable',
        path: missing,
        protectList: null,
        reason,
        warnings: [],
      });
    });
  });
});

describe(parseActiveDays, () => {
  it('accepts a positive whole number', () => {
    expect(parseActiveDays('7')).toBe(7);
  });

  it.each([['0'], ['-1'], ['1.5'], ['abc'], ['']])('rejects %o', (raw) => {
    expect(() => parseActiveDays(raw)).toThrow('must be a positive whole number of days');
  });
});

// region | Helpers

/**
 * Builds effects whose home directory is the tree and whose working directory is `cwd`, a path relative to the tree,
 * with the clock at `NOW`.
 */
function buildEffects(
  tree: TempTree,
  { cwd = '', ...overrides }: Omit<Partial<ThorNodeEffects>, 'cwd'> & { cwd?: string } = {},
): ThorNodeEffects {
  return buildThorNodeEffects({ cwd: tree.resolve(cwd), homeDir: tree.dir, now: () => NOW, ...overrides });
}

/**
 * Creates three projects under `repos/`: one active three days ago, and two stale for a hundred days, one of them
 * named to match a `*.live` pattern, each with a git index whose mtime records its activity.
 */
function createProjects(): TempTree {
  const tree = createTempTree({
    'repos/active/.git/index': '',
    'repos/active/node_modules/pkg/index.js': 'x'.repeat(4096),
    'repos/keep.live/.git/index': '',
    'repos/keep.live/node_modules/pkg/index.js': 'x'.repeat(4096),
    'repos/stale/.git/index': '',
    'repos/stale/node_modules/pkg/index.js': 'x'.repeat(4096),
  });
  setActivity(tree, 'repos/active', NOW - 3 * DAY_MS);
  setActivity(tree, 'repos/keep.live', NOW - 100 * DAY_MS);
  setActivity(tree, 'repos/stale', NOW - 100 * DAY_MS);

  return tree;
}

/** Lists the projects under `repos/` that still have a `node_modules` directory. */
function listRemaining(tree: TempTree): string[] {
  return tree.list('repos').filter((project) => tree.exists(`repos/${project}/node_modules`));
}

/** Sets a project's git index mtime, which records its last activity. */
function setActivity(tree: TempTree, project: string, time: number): void {
  const date = new Date(time);
  fs.utimesSync(tree.resolve(`${project}/.git/index`), date, date);
}

// endregion | Helpers
