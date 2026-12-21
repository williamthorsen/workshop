import { mkdirSync, readFileSync } from 'node:fs';

import { createTextBuffer } from '@williamthorsen/toolbelt.cli/candidate';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { buildRecordFixture } from '../../test-utils/build-record-fixture.ts';
import { run } from '../run.ts';
import { buildRunEffects } from '../test-utils/build-run-effects.ts';

const RECORD = JSON.stringify(buildRecordFixture());

const IMAGES = {
  'run/engraving-1.png': 'png',
  'run/engraving-2.png': 'png',
  'run/oil-1.png': 'png',
  'run/oil-2.png': 'png',
};

describe('thor-image review', () => {
  it('writes review.html into the run directory and prints its path, on a machine without Apple Silicon', async () => {
    using tree = createTempTree({ 'run/run.json': RECORD, ...IMAGES });

    const result = await runReview(tree, ['run']);

    expect(result).toStrictEqual({ exitCode: 0, stderr: '', stdout: `${tree.resolve('run/review.html')}\n` });
    const html = readFileSync(tree.resolve('run/review.html'), 'utf8');
    expect(html).toContain('<figcaption>engraving, seed 2</figcaption>');
    expect(html).not.toContain('File missing');
  });

  it('prints the path and the missing files as JSON, warns of each missing file, and still writes the page', async () => {
    const { 'run/oil-2.png': _absent, ...present } = IMAGES;
    using tree = createTempTree({ 'run/run.json': RECORD, ...present });
    mkdirSync(tree.resolve('run/engraving-1.png.d'));

    const result = await runReview(tree, ['run', '--json']);

    expect(result.exitCode).toBe(0);
    expect(result.stderr).toBe('thor-image review: oil-2.png is missing from run\n');
    expect(JSON.parse(result.stdout)).toStrictEqual({ missing: ['oil-2.png'], path: tree.resolve('run/review.html') });
    expect(readFileSync(tree.resolve('run/review.html'), 'utf8')).toContain('<span>File missing</span>');
  });

  it('counts a directory named like an image as missing', async () => {
    const { 'run/oil-1.png': _absent, ...present } = IMAGES;
    using tree = createTempTree({ 'run/run.json': RECORD, ...present });
    mkdirSync(tree.resolve('run/oil-1.png'));

    const result = await runReview(tree, ['run']);

    expect(result.stderr).toBe('thor-image review: oil-1.png is missing from run\n');
  });

  it('replaces a page that an earlier review wrote', async () => {
    using tree = createTempTree({ 'run/run.json': RECORD, 'run/review.html': 'stale', ...IMAGES });

    await runReview(tree, ['run']);

    expect(readFileSync(tree.resolve('run/review.html'), 'utf8')).toMatch(/^<!doctype html>/);
  });

  it('reports a directory without a run record', async () => {
    using tree = createTempTree({ 'run/oil-1.png': 'png' });

    await expect(runReview(tree, ['run'])).resolves.toStrictEqual({
      exitCode: 1,
      stderr: 'thor-image: cannot read run/run.json: ENOENT; give a directory that generate wrote\n',
      stdout: '',
    });
  });

  it('reports every problem in an invalid record and writes no page', async () => {
    using tree = createTempTree({ 'run/run.json': JSON.stringify({ ...buildRecordFixture(), dryRun: 1, modelId: 3 }) });

    const result = await runReview(tree, ['run']);

    expect(result).toStrictEqual({
      exitCode: 1,
      stderr: [
        'thor-image: the run record run/run.json is invalid:',
        '  dryRun: must be true or false',
        '  modelId: must be a string',
        '',
      ].join('\n'),
      stdout: '',
    });
    expect(() => readFileSync(tree.resolve('run/review.html'))).toThrow('ENOENT');
  });

  it('refuses the record of a dry run', async () => {
    using tree = createTempTree({ 'run/run.json': JSON.stringify(buildRecordFixture({ dryRun: true })) });

    await expect(runReview(tree, ['run'])).resolves.toStrictEqual({
      exitCode: 1,
      stderr:
        'thor-image: run is the record of a dry run, which rendered no images; run generate without --dry-run first\n',
      stdout: '',
    });
  });

  it('is listed in the root help and documents itself', async () => {
    using tree = createTempTree({});

    const root = await runWithArgs(tree, ['--help']);
    const own = await runReview(tree, ['--help']);

    expect(root.stdout).toMatch(/^ {2}review +Write a contact sheet of a run's images$/m);
    expect(own.exitCode).toBe(0);
    expect(own.stdout).toContain('<run-dir>');
    expect(own.stdout).toContain('--json');
    expect(own.stdout).toContain('open "$(thor-image review ./runs/20261124-123456)"');
  });
});

// region | Helpers

/** Runs `thor-image review` with `args` in `tree`, collecting what it writes to each stream. */
async function runReview(tree: TempTree, args: string[]): Promise<RunResult> {
  return runWithArgs(tree, ['review', ...args]);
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
