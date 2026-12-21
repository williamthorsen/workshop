import { chmodSync, symlinkSync } from 'node:fs';

import { createTextBuffer } from '@williamthorsen/toolbelt.cli/candidate';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { buildRecordFixture } from '../../test-utils/build-record-fixture.ts';
import { run } from '../run.ts';
import { buildRunEffects } from '../test-utils/build-run-effects.ts';

/** A run created three weeks before `FIXED_NOW`. */
const OLD_RECORD = JSON.stringify(buildRecordFixture({ createdAt: '2026-11-03T12:00:00.000Z' }));

/** A run created twelve hours before `FIXED_NOW`. */
const RECENT_RECORD = JSON.stringify(buildRecordFixture({ createdAt: '2026-11-24T00:34:56.789Z' }));

const KEPT = JSON.stringify({
  kept: [
    { file: 'oil-1.png', keptAt: '2026-11-03T13:00:00.000Z', spec: '/repo/hero.render.yaml', to: '/repo/hero.png' },
  ],
});

describe('thor-image prune', () => {
  it('deletes the unkept images of runs older than seven days, and keeps the records and the kept image', async () => {
    using tree = createTempTree({
      'runs/a/run.json': OLD_RECORD,
      'runs/a/kept.json': KEPT,
      'runs/a/review.html': '<!doctype html>',
      ...buildImages('a'),
      'runs/b/run.json': RECENT_RECORD,
      ...buildImages('b'),
    });

    const result = await runPrune(tree, ['--output-dir', 'runs']);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: [
        `${tree.resolve('runs/a')}: deleted 3 images (0.9 MB)`,
        'thor-image prune: deleted 3 images (0.9 MB) from runs older than 7d',
        '',
      ].join('\n'),
    });
    expect(listPresent(tree, 'a')).toStrictEqual(['kept.json', 'oil-1.png', 'review.html', 'run.json']);
    expect(listPresent(tree, 'b')).toHaveLength(5);
  });

  it('prunes runs older than --older-than', async () => {
    using tree = createTempTree({ 'runs/b/run.json': RECENT_RECORD, ...buildImages('b') });

    const result = await runPrune(tree, ['--output-dir', 'runs', '--older-than', '1h']);

    expect(result.stdout).toContain('thor-image prune: deleted 4 images (1.0 MB) from runs older than 1h');
    expect(listPresent(tree, 'b')).toStrictEqual(['run.json']);
  });

  it('lists what it would delete under --dry-run, and deletes nothing', async () => {
    using tree = createTempTree({ 'runs/a/run.json': OLD_RECORD, ...buildImages('a') });

    const result = await runPrune(tree, ['--output-dir', 'runs', '--dry-run']);

    expect(result.stdout).toBe(
      [
        `${tree.resolve('runs/a')}: would delete 4 images (1.0 MB)`,
        'thor-image prune: would delete 4 images (1.0 MB) from runs older than 7d',
        '',
      ].join('\n'),
    );
    expect(listPresent(tree, 'a')).toHaveLength(5);
  });

  describe('under --whole-runs', () => {
    it('deletes a run without a kept image, and prunes the images of a run with one', async () => {
      using tree = createTempTree({
        'runs/a/run.json': OLD_RECORD,
        'runs/a/kept.json': KEPT,
        ...buildImages('a'),
        'runs/c/run.json': OLD_RECORD,
        'runs/c/review.html': 'page',
        ...buildImages('c'),
      });

      const result = await runPrune(tree, ['--output-dir', 'runs', '--whole-runs']);

      expect(result.stdout).toBe(
        [
          `${tree.resolve('runs/a')}: deleted 3 images (0.9 MB); kept the run, which has a kept image`,
          `${tree.resolve('runs/c')}: deleted the run (1.0 MB)`,
          'thor-image prune: deleted 3 images and 1 run (1.9 MB) from runs older than 7d',
          '',
        ].join('\n'),
      );
      expect(tree.exists('runs/c')).toBe(false);
      expect(listPresent(tree, 'a')).toStrictEqual(['kept.json', 'oil-1.png', 'run.json']);
    });

    it('keeps a run that contains a file that thor-image did not write', async () => {
      using tree = createTempTree({ 'runs/a/run.json': OLD_RECORD, 'runs/a/notes.txt': 'mine', ...buildImages('a') });

      const result = await runPrune(tree, ['--output-dir', 'runs', '--whole-runs']);

      expect(result.stdout).toContain(
        `${tree.resolve('runs/a')}: deleted 4 images (1.0 MB); kept the run, which contains files that thor-image did not write`,
      );
      expect(listPresent(tree, 'a')).toStrictEqual(['notes.txt', 'run.json']);
    });

    it('does not follow or delete a symlink named like an image', async () => {
      using tree = createTempTree({ 'runs/a/run.json': OLD_RECORD, 'elsewhere/oil-1.png': 'precious' });
      symlinkSync(tree.resolve('elsewhere/oil-1.png'), tree.resolve('runs/a/oil-1.png'));

      const result = await runPrune(tree, ['--output-dir', 'runs', '--whole-runs']);

      expect(result.stdout).toBe('thor-image prune: found nothing to delete in runs older than 7d\n');
      expect(tree.exists('runs/a/oil-1.png')).toBe(true);
      expect(tree.read('elsewhere/oil-1.png')).toBe('precious');
    });
  });

  it('prints the result as JSON', async () => {
    using tree = createTempTree({ 'runs/a/run.json': OLD_RECORD, 'runs/a/kept.json': KEPT, ...buildImages('a') });

    const result = await runPrune(tree, ['--output-dir', 'runs', '--json', '--dry-run']);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      bytes: 900_000,
      dryRun: true,
      olderThan: '7d',
      outputDir: tree.resolve('runs'),
      runs: [
        {
          bytes: 900_000,
          deleted: ['engraving-1.png', 'engraving-2.png', 'oil-2.png'].map((file) => tree.resolve(`runs/a/${file}`)),
          runDir: tree.resolve('runs/a'),
          wholeRun: false,
        },
      ],
      skipped: [],
    });
  });

  it('states under --json why --whole-runs kept a run', async () => {
    using tree = createTempTree({ 'runs/a/run.json': OLD_RECORD, 'runs/a/kept.json': KEPT, ...buildImages('a') });

    const result = await runPrune(tree, ['--output-dir', 'runs', '--json', '--whole-runs', '--dry-run']);

    expect(JSON.parse(result.stdout)).toMatchObject({ runs: [{ reason: 'has-kept', wholeRun: false }] });
  });

  it('lists a whole run by its directory under --json', async () => {
    using tree = createTempTree({ 'runs/a/run.json': OLD_RECORD, ...buildImages('a') });

    const result = await runPrune(tree, ['--output-dir', 'runs', '--json', '--whole-runs']);

    expect(JSON.parse(result.stdout)).toMatchObject({
      runs: [{ deleted: [tree.resolve('runs/a')], runDir: tree.resolve('runs/a'), wholeRun: true }],
    });
  });

  it('skips and reports a run whose record is invalid, prunes the others, and exits 1', async () => {
    using tree = createTempTree({
      'runs/a/run.json': OLD_RECORD,
      ...buildImages('a'),
      'runs/z/run.json': JSON.stringify({ ...buildRecordFixture(), modelId: 3 }),
      ...buildImages('z'),
    });

    const result = await runPrune(tree, ['--output-dir', 'runs', '--json']);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe(
      `thor-image prune: skipped ${tree.resolve('runs/z')}: run.json: modelId: must be a string\n`,
    );
    expect(JSON.parse(result.stdout)).toMatchObject({
      runs: [{ runDir: tree.resolve('runs/a') }],
      skipped: [{ problems: ['run.json: modelId: must be a string'], runDir: tree.resolve('runs/z') }],
    });
    expect(listPresent(tree, 'a')).toStrictEqual(['run.json']);
    expect(listPresent(tree, 'z')).toHaveLength(5);
  });

  it('reports a deletion that fails, naming the runs already pruned, and exits 1', async () => {
    using tree = createTempTree({
      'runs/a/run.json': OLD_RECORD,
      ...buildImages('a'),
      'runs/b/run.json': OLD_RECORD,
      ...buildImages('b'),
    });
    chmodSync(tree.resolve('runs/b'), 0o555);
    try {
      const result = await runPrune(tree, ['--output-dir', 'runs']);

      expect(result).toStrictEqual({
        exitCode: 1,
        stderr: `thor-image: cannot delete from ${tree.resolve('runs/b')}: EACCES; 1 run pruned before it stays pruned\n`,
        stdout: '',
      });
      expect(listPresent(tree, 'a')).toStrictEqual(['run.json']);
    } finally {
      // Restore write access so that the tree's disposal can remove the directory.
      chmodSync(tree.resolve('runs/b'), 0o755);
    }
  });

  it('ignores a directory without a run record', async () => {
    using tree = createTempTree({ 'runs/other/oil-1.png': 'png' });

    const result = await runPrune(tree, ['--output-dir', 'runs']);

    expect(result.stdout).toBe('thor-image prune: found nothing to delete in runs older than 7d\n');
    expect(tree.exists('runs/other/oil-1.png')).toBe(true);
  });

  it('reports nothing to delete when the output directory does not exist', async () => {
    using tree = createTempTree({});

    await expect(runPrune(tree, ['--output-dir', 'absent'])).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: 'thor-image prune: found nothing to delete in runs older than 7d\n',
    });
  });

  it("prunes the project's runs under the user's cache by default", async () => {
    using tree = createTempTree({
      'cache/thor-image/project/a/run.json': OLD_RECORD,
      'cache/thor-image/project/a/oil-1.png': 'o'.repeat(100_000),
    });

    const result = await runPrune(tree, ['--dry-run'], { XDG_CACHE_HOME: tree.resolve('cache') });

    expect(result.stdout).toContain(`${tree.resolve('cache/thor-image/project/a')}: would delete 1 image (0.1 MB)`);
  });

  it.each([['0d'], ['7w'], ['soon']])('refuses --older-than %o as a usage error', async (value) => {
    using tree = createTempTree({});

    const result = await runPrune(tree, ['--older-than', value]);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(`a duration is a whole number and s, m, h, or d, such as 7d, not ${value}`);
  });

  describe('given run directories', () => {
    it('prunes the named runs whatever their age, and leaves the runs not named', async () => {
      using tree = createTempTree({
        'runs/a/run.json': RECENT_RECORD,
        ...buildImages('a'),
        'runs/b/run.json': RECENT_RECORD,
        ...buildImages('b'),
        'runs/c/run.json': OLD_RECORD,
        ...buildImages('c'),
      });

      const result = await runPrune(tree, ['runs/a', 'runs/b']);

      expect(result).toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: [
          `${tree.resolve('runs/a')}: deleted 4 images (1.0 MB)`,
          `${tree.resolve('runs/b')}: deleted 4 images (1.0 MB)`,
          'thor-image prune: deleted 8 images (2.0 MB) from the named runs',
          '',
        ].join('\n'),
      });
      expect(listPresent(tree, 'c')).toHaveLength(5);
    });

    it('reads a run named twice once', async () => {
      using tree = createTempTree({ 'runs/a/run.json': RECENT_RECORD, ...buildImages('a') });

      const result = await runPrune(tree, ['runs/a', `${tree.resolve('runs/a')}/`]);

      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain('deleted 4 images (1.0 MB) from the named runs');
    });

    it('deletes a named run without a kept image under --whole-runs, and keeps one with a kept image', async () => {
      using tree = createTempTree({
        'runs/a/run.json': RECENT_RECORD,
        'runs/a/kept.json': KEPT,
        ...buildImages('a'),
        'runs/b/run.json': RECENT_RECORD,
        ...buildImages('b'),
      });

      const result = await runPrune(tree, ['--whole-runs', 'runs/a', 'runs/b']);

      expect(result.stdout).toContain(`${tree.resolve('runs/b')}: deleted the run (1.0 MB)`);
      expect(tree.exists('runs/b')).toBe(false);
      expect(listPresent(tree, 'a')).toStrictEqual(['kept.json', 'oil-1.png', 'run.json']);
    });

    it('omits the threshold and the output directory from the JSON result', async () => {
      using tree = createTempTree({ 'runs/a/run.json': RECENT_RECORD, ...buildImages('a') });

      const result = await runPrune(tree, ['--json', '--dry-run', 'runs/a']);

      const parsed: unknown = JSON.parse(result.stdout);
      expect(parsed).toMatchObject({ bytes: 1_000_000, dryRun: true, runs: [{ runDir: tree.resolve('runs/a') }] });
      expect(parsed).not.toHaveProperty('olderThan');
      expect(parsed).not.toHaveProperty('outputDir');
    });

    it('skips and reports a named directory without a run record, prunes the others, and exits 1', async () => {
      using tree = createTempTree({
        'runs/a/run.json': RECENT_RECORD,
        ...buildImages('a'),
        'runs/other/oil-1.png': 'png',
      });

      const result = await runPrune(tree, ['runs/other', 'runs/a']);

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(
        `thor-image prune: skipped ${tree.resolve('runs/other')}: run.json: cannot read: ENOENT\n`,
      );
      expect(listPresent(tree, 'a')).toStrictEqual(['run.json']);
      expect(tree.exists('runs/other/oil-1.png')).toBe(true);
    });

    it('skips and reports a named run whose record is invalid, and exits 1', async () => {
      using tree = createTempTree({
        'runs/z/run.json': JSON.stringify({ ...buildRecordFixture(), modelId: 3 }),
        ...buildImages('z'),
      });

      const result = await runPrune(tree, ['runs/z']);

      expect(result.exitCode).toBe(1);
      expect(result.stderr).toBe(
        `thor-image prune: skipped ${tree.resolve('runs/z')}: run.json: modelId: must be a string\n`,
      );
      expect(listPresent(tree, 'z')).toHaveLength(5);
    });

    it.each([
      ['--older-than', ['--older-than', '1d']],
      ['--output-dir', ['--output-dir', 'runs']],
    ])('refuses %s as a usage error', async (flag, flagArgs) => {
      using tree = createTempTree({ 'runs/a/run.json': RECENT_RECORD, ...buildImages('a') });

      const result = await runPrune(tree, [...flagArgs, 'runs/a']);

      expect(result.exitCode).toBe(2);
      expect(result.stderr).toContain(`${flag} does not apply to named runs, which prune whatever their age`);
      expect(listPresent(tree, 'a')).toHaveLength(5);
    });
  });

  it('prints its help, naming the default threshold', async () => {
    using tree = createTempTree({});

    const result = await runPrune(tree, ['--help']);

    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('--older-than');
    expect(result.stdout).toContain('Default: 7d');
    expect(result.stdout).toContain('--whole-runs');
    expect(result.stdout).toContain('run-dir');
  });
});

// region | Helpers

/** The four images of a run named `name`, of 100,000 to 400,000 bytes. */
function buildImages(name: string): Record<string, string> {
  return {
    [`runs/${name}/engraving-1.png`]: 'e'.repeat(300_000),
    [`runs/${name}/engraving-2.png`]: 'e'.repeat(400_000),
    [`runs/${name}/oil-1.png`]: 'o'.repeat(100_000),
    [`runs/${name}/oil-2.png`]: 'o'.repeat(200_000),
  };
}

/** Lists the names in the run directory `name`, sorted. */
function listPresent(tree: TempTree, name: string): string[] {
  return tree.list(`runs/${name}`);
}

/** Runs `thor-image prune` with `args` in `tree`, collecting what it writes to each stream. */
async function runPrune(
  tree: TempTree,
  args: string[],
  env: Readonly<Record<string, string>> = {},
): Promise<{ exitCode: number; stderr: string; stdout: string }> {
  const stdout = createTextBuffer();
  const stderr = createTextBuffer();
  const effects = buildRunEffects({ cwd: tree.resolve('.'), env: { PATH: '/usr/bin', ...env } });
  const exitCode = await run(['prune', ...args], effects, { stderr, stdout });
  return { exitCode, stderr: stderr.text, stdout: stdout.text };
}

// endregion | Helpers
