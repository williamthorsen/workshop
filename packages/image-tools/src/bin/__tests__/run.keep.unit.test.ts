import { readFileSync } from 'node:fs';

import { createTextBuffer } from '@williamthorsen/toolbelt.cli/candidate';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { buildRecordFixture } from '../../test-utils/build-record-fixture.ts';
import { run } from '../run.ts';
import { buildRunEffects, FIXED_NOW } from '../test-utils/build-run-effects.ts';

const RECORD = JSON.stringify(buildRecordFixture());

const RUN = { 'run/oil-1.png': 'oil one', 'run/oil-2.png': 'oil two', 'run/run.json': RECORD };

describe('thor-image keep', () => {
  it('copies the image, writes its spec beside it, records the adoption, and prints both paths', async () => {
    using tree = createTempTree(RUN);

    const result = await runKeep(tree, ['run/oil-2.png', '--to', 'assets']);

    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: `${tree.resolve('assets/oil-2.png')}\n${tree.resolve('assets/oil-2.render.yaml')}\n`,
    });
    expect(readFileSync(tree.resolve('assets/oil-2.png'), 'utf8')).toBe('oil two');
    expect(readFileSync(tree.resolve('assets/oil-2.render.yaml'), 'utf8')).toContain('seeds:\n  - 2\n');
    expect(readKept(tree)).toStrictEqual({
      kept: [
        {
          file: 'oil-2.png',
          keptAt: FIXED_NOW.toISOString(),
          spec: tree.resolve('assets/oil-2.render.yaml'),
          to: tree.resolve('assets/oil-2.png'),
        },
      ],
    });
  });

  it('names the copy and the spec with --name and prints their paths as JSON', async () => {
    using tree = createTempTree(RUN);

    const result = await runKeep(tree, ['run/oil-1.png', '--to', 'assets', '--name', 'hero', '--json']);

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      image: tree.resolve('assets/hero.png'),
      spec: tree.resolve('assets/hero.render.yaml'),
    });
  });

  it('refuses an existing copy without --force, writing nothing, and replaces it with --force', async () => {
    using tree = createTempTree({ ...RUN, 'assets/hero.png': 'old' });

    const refused = await runKeep(tree, ['run/oil-1.png', '--to', 'assets', '--name', 'hero']);

    expect(refused).toStrictEqual({
      exitCode: 1,
      stderr: `thor-image: ${tree.resolve('assets/hero.png')} already exists; give --force to replace, or --name to keep the image under another name\n`,
      stdout: '',
    });
    expect(readFileSync(tree.resolve('assets/hero.png'), 'utf8')).toBe('old');
    expect(() => readFileSync(tree.resolve('assets/hero.render.yaml'))).toThrow('ENOENT');
    expect(() => readKept(tree)).toThrow('ENOENT');

    const forced = await runKeep(tree, ['run/oil-1.png', '--to', 'assets', '--name', 'hero', '--force']);

    expect(forced.exitCode).toBe(0);
    expect(readFileSync(tree.resolve('assets/hero.png'), 'utf8')).toBe('oil one');
  });

  it('appends a second adoption of the same image to the list of kept images', async () => {
    using tree = createTempTree(RUN);

    await runKeep(tree, ['run/oil-1.png', '--to', 'assets']);
    await runKeep(tree, ['run/oil-1.png', '--to', 'other']);

    expect(readKept(tree).kept.map((entry) => entry.to)).toStrictEqual([
      tree.resolve('assets/oil-1.png'),
      tree.resolve('other/oil-1.png'),
    ]);
  });

  it.each([
    [
      'a directory without a run record',
      { 'run/oil-1.png': 'png' },
      'run/oil-1.png',
      'cannot read run/run.json: ENOENT; give an image in a directory that generate wrote',
    ],
    [
      'the record of a dry run',
      { 'run/oil-1.png': 'png', 'run/run.json': JSON.stringify(buildRecordFixture({ dryRun: true })) },
      'run/oil-1.png',
      'run is the record of a dry run, which rendered no images; run generate without --dry-run first',
    ],
    [
      'an image that the record does not list',
      { ...RUN, 'run/other.png': 'png' },
      'run/other.png',
      'run/run.json does not list other.png; give an image of the run',
    ],
    [
      'an image whose file is missing',
      RUN,
      'run/engraving-1.png',
      'run/engraving-1.png is missing; it may have been deleted',
    ],
    [
      'a styled image of a run without a subject',
      { ...RUN, 'run/run.json': JSON.stringify(buildRecordFixture({ subject: null })) },
      'run/oil-1.png',
      'the run record run/run.json is invalid: oil-1.png has the style oil, but the run states no subject',
    ],
  ])('refuses %s', async (_label, files, image, message) => {
    using tree = createTempTree(files);

    await expect(runKeep(tree, [image, '--to', 'assets'])).resolves.toStrictEqual({
      exitCode: 1,
      stderr: `thor-image: ${message}\n`,
      stdout: '',
    });
  });

  it.each([
    [['--name', 'a/b'], '--name takes a file name without a directory, not "a/b"'],
    [['--name', 'hero.png'], '--name takes the name without its extension; give hero'],
    [[], '--to is required; name the directory to copy the image into'],
  ])('reports a usage error for %o', async (extra, message) => {
    using tree = createTempTree(RUN);
    const args = extra.length === 0 ? ['run/oil-1.png'] : ['run/oil-1.png', '--to', 'assets', ...extra];

    const result = await runKeep(tree, args);

    expect(result.exitCode).toBe(2);
    expect(result.stderr).toContain(message);
  });

  it('warns of a reference that no longer exists and still writes the spec', async () => {
    const fixture = buildRecordFixture();
    const images = fixture.images.map((image) => ({
      ...image,
      settings: { ...image.settings, references: ['/gone/scene.png'], variant: 'edit' },
    }));
    using tree = createTempTree({ ...RUN, 'run/run.json': JSON.stringify({ ...fixture, images }) });

    const result = await runKeep(tree, ['run/oil-1.png', '--to', 'assets']);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('thor-image keep: the reference /gone/scene.png is missing; generate --spec needs it\n');
    expect(readFileSync(tree.resolve('assets/oil-1.render.yaml'), 'utf8')).toContain('references:\n');
  });

  it('is listed in the root help and documents itself', async () => {
    using tree = createTempTree({});

    const root = await runWithArgs(tree, ['--help']);
    const own = await runKeep(tree, ['--help']);

    expect(root.stdout).toMatch(/^ {2}keep +Copy a chosen image out of a run with the spec that reproduces it$/m);
    expect(own.exitCode).toBe(0);
    expect(own.stdout).toContain('kept.json');
    expect(own.stdout).toContain('--force');
    expect(own.stdout).toContain('thor-image keep ./runs/20261124-123456/oil-1042.png --to ./assets --name hero');
  });
});

// region | Helpers

/** Reads the run's list of kept images. */
function readKept(tree: TempTree): { kept: Array<{ file: string; keptAt: string; spec: string; to: string }> } {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-return -- the test reads back a file that it wrote.
  return JSON.parse(readFileSync(tree.resolve('run/kept.json'), 'utf8'));
}

/** Runs `thor-image keep` with `args` in `tree`, collecting what it writes to each stream. */
async function runKeep(tree: TempTree, args: string[]): Promise<RunResult> {
  return runWithArgs(tree, ['keep', ...args]);
}

/** Runs `thor-image` with `args` in `tree` on a machine without Apple Silicon, collecting each stream. */
async function runWithArgs(tree: TempTree, args: string[]): Promise<RunResult> {
  const stdout = createTextBuffer();
  const stderr = createTextBuffer();
  const effects = buildRunEffects({ arch: 'x64', cwd: tree.resolve('.'), platform: 'linux' });
  const exitCode = await run(args, effects, { stderr, stdout });
  return { exitCode, stderr: stderr.text, stdout: stdout.text };
}

/** What one run wrote to each stream, and its exit code. */
interface RunResult {
  readonly exitCode: number;
  readonly stderr: string;
  readonly stdout: string;
}

// endregion | Helpers
