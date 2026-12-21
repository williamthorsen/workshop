import { existsSync, readdirSync, readFileSync } from 'node:fs';

import { createTextBuffer } from '@williamthorsen/toolbelt.cli/candidate';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { run, type RunEffects } from '../run.ts';
import { buildRunEffects, DRAWN_SEED } from '../test-utils/build-run-effects.ts';
import { createFakeWorker } from '../test-utils/create-fake-worker.ts';

const RUN_NAME = '20261124-123456Z';

/** The default parent of a run, relative to the temp tree, whose `cache` the helper names as `XDG_CACHE_HOME`. */
const DEFAULT_PARENT = 'cache/thor-image/project';

describe('thor-image generate', () => {
  it('renders every style and seed in one worker run and writes the record beside the images', async () => {
    using tree = createTempTree({});
    const worker = createFakeWorker();

    const result = await runGenerate(
      tree,
      ['a lighthouse', '--style', 'oil', '--style', 'noir', '--seed', '1', '--seed', '2'],
      { runWorker: worker.runWorker },
    );

    const runDir = tree.resolve(`${DEFAULT_PARENT}/${RUN_NAME}`);
    expect(result).toStrictEqual({
      exitCode: 0,
      stderr: [
        'thor-image generate: rendering 4 images with qwen-image-2.1-turbo (mflux 0.24.0)',
        'rendered oil, seed 1 (1/4)',
        'rendered oil, seed 2 (2/4)',
        'rendered noir, seed 1 (3/4)',
        'rendered noir, seed 2 (4/4)',
        '',
      ].join('\n'),
      stdout: `thor-image generate: wrote 4 images and run.json to ${runDir}\n`,
    });
    expect(worker.requests).toHaveLength(1);
    expect(readRecord(runDir)).toMatchObject({
      createdAt: '2026-11-24T12:34:56.789Z',
      dryRun: false,
      failure: null,
      modelId: 'qwen-image-2.1-turbo',
      runDir,
      subject: 'a lighthouse',
    });
    expect(readRecord(runDir).images[0]).toStrictEqual({
      file: 'oil-1.png',
      licence: { name: 'Qwen Research License', url: 'https://huggingface.co/Qwen/Qwen-Image-2.1-Turbo' },
      mfluxVersion: '0.24.0',
      model: 'Qwen/Qwen-Image-2.1-Turbo',
      negativePrompt: null,
      prompt: expect.stringContaining('a lighthouse'),
      seed: 1,
      settings: {
        guidance: 1,
        height: 1024,
        references: [],
        sizeFromReference: false,
        steps: 8,
        variant: 'txt2img',
        width: 1024,
      },
      style: 'oil',
    });
  });

  it('draws one seed when none is given', async () => {
    using tree = createTempTree({});
    const worker = createFakeWorker();

    await runGenerate(tree, ['a fox', '--style', 'noir'], { runWorker: worker.runWorker });

    expect(worker.requests[0]?.jobs.map(({ seed }) => seed)).toStrictEqual([DRAWN_SEED]);
  });

  it('prints only the record under --json', async () => {
    using tree = createTempTree({});

    const { exitCode, stdout } = await runGenerate(tree, ['a fox', '--style', 'noir', '--seed', '3', '--json'], {
      runWorker: createFakeWorker().runWorker,
    });

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toStrictEqual(readRecord(tree.resolve(`${DEFAULT_PARENT}/${RUN_NAME}`)));
  });

  it('resolves a relative --output-dir and --reference against the working directory', async () => {
    using tree = createTempTree({ 'in/scene.png': 'png' });
    const worker = createFakeWorker();

    await runGenerate(tree, ['a fox', '-s', 'oil', '-r', 'in/scene.png', '-o', 'out', '--seed', '5'], {
      runWorker: worker.runWorker,
    });

    expect(worker.requests[0]).toMatchObject({
      jobs: [{ height: null, output: tree.resolve(`out/${RUN_NAME}/oil-5.png`), width: null }],
      references: [tree.resolve('in/scene.png')],
      variant: 'edit',
    });
  });

  it('falls back to ~/.cache when XDG_CACHE_HOME is unset', async () => {
    using tree = createTempTree({});

    const { stdout } = await runGenerate(tree, ['a fox', '--style', 'oil', '--seed', '1', '-n'], {
      env: { PATH: '/usr/bin' },
      homeDir: tree.resolve('home'),
    });

    expect(stdout).toContain(`into ${tree.resolve(`home/.cache/thor-image/project/${RUN_NAME}`)}\n`);
  });

  it('does not derive the project name when --output-dir gives the directory', async () => {
    using tree = createTempTree({});

    const { exitCode } = await runGenerate(tree, ['a fox', '--style', 'oil', '-o', 'out', '-n'], {
      readProjectName: () => {
        throw new Error('The test did not expect the project name to be read.');
      },
    });

    expect(exitCode).toBe(0);
  });

  it('suffixes the run directory when a run of the same second exists', async () => {
    using tree = createTempTree({ [`${DEFAULT_PARENT}/${RUN_NAME}/oil-1.png`]: 'png' });
    const worker = createFakeWorker();

    await runGenerate(tree, ['a fox', '--style', 'oil', '--seed', '1'], { runWorker: worker.runWorker });

    expect(worker.requests[0]?.jobs[0]?.output).toBe(tree.resolve(`${DEFAULT_PARENT}/${RUN_NAME}-2/oil-1.png`));
    expect(existsSync(tree.resolve(`${DEFAULT_PARENT}/${RUN_NAME}-2/run.json`))).toBe(true);
  });

  describe('under --dry-run', () => {
    it('prints each image, its prompt, and the settings, and neither renders nor creates anything', async () => {
      using tree = createTempTree({});

      const { exitCode, stdout } = await runGenerate(tree, ['a fox', '--style', 'oil', '--seed', '1', '-n']);

      expect(exitCode).toBe(0);
      expect(stdout).toContain('oil, seed 1 -> oil-1.png\n  prompt: a Dutch Golden Age oil painting of a fox');
      expect(stdout).toContain(
        `thor-image generate: dry run; would render 1 image with qwen-image-2.1-turbo at 8 steps, guidance 1 into ${tree.resolve(`${DEFAULT_PARENT}/${RUN_NAME}`)}`,
      );
      expect(stdout).not.toContain('negative prompt');
      expect(readdirSync(tree.resolve('.'))).toStrictEqual([]);
    });

    it('prints the negative prompt and the settings of a model that applies one', async () => {
      using tree = createTempTree({});

      const { stdout } = await runGenerate(tree, ['a fox', '-s', 'oil', '--seed', '1', '-m', 'qwen-image-2512', '-n']);

      expect(stdout).toContain('\n  negative prompt: photograph, digital art, flat colours\n');
      expect(stdout).toContain('with qwen-image-2512 at 40 steps, guidance 4 into');
    });

    it('prints the planned record under --json', async () => {
      using tree = createTempTree({});

      const { stdout } = await runGenerate(tree, ['a fox', '--style', 'oil', '--seed', '1', '--dry-run', '--json']);

      expect(JSON.parse(stdout)).toMatchObject({
        dryRun: true,
        images: [
          { file: 'oil-1.png', mfluxVersion: '0.24.0', settings: { guidance: 1, height: 1024, steps: 8, width: 1024 } },
        ],
      });
    });

    it('runs on a machine that cannot render', async () => {
      using tree = createTempTree({});

      const { exitCode } = await runGenerate(tree, ['a fox', '--style', 'oil', '-n'], {
        arch: 'x64',
        platform: 'linux',
      });

      expect(exitCode).toBe(0);
    });
  });

  describe('given a bad invocation', () => {
    it.each([
      { args: ['a fox'], expected: 'thor-image: --style is required; name one or more styles, or all' },
      { args: ['a fox', '--style', 'oyl'], expected: "Did you mean 'oil'?" },
      { args: ['a fox', '--style', 'oil', '--seed', '1.5'], expected: 'a seed is an integer from 0 to 4294967295' },
      { args: ['a fox', '--style', 'oil', '--size', '1000x1000'], expected: 'positive multiples of 32' },
      { args: ['a fox', '--style', 'oil', '--model', 'sdxl'], expected: 'qwen-image-2.1-turbo' },
      {
        args: ['a fox', '--style', 'oil', '--model', 'z-image-turbo', '--reference', 'absent.png'],
        expected: 'z-image-turbo has no edit variant',
      },
      { args: ['a fox', '--style', 'oil', '--reference', 'absent.png'], expected: 'absent.png: file not found' },
    ])('exits 2 and writes nothing: $args', async ({ args, expected }) => {
      using tree = createTempTree({});

      const { exitCode, stderr, stdout } = await runGenerate(tree, args);

      expect(exitCode).toBe(2);
      expect(stdout).toBe('');
      expect(stderr).toContain(expected);
      expect(stderr).toContain("Try 'thor-image generate --help'.");
      expect(readdirSync(tree.resolve('.'))).toStrictEqual([]);
    });
  });

  describe('given --spec', () => {
    it('renders what the spec declares and records the spec and the version', async () => {
      using tree = createTempTree({
        'art/fox.yaml': spec(
          'subject: a fox',
          'styles: [oil, noir]',
          'seeds: [1]',
          'size: 768x512',
          'model: z-image-turbo',
        ),
      });
      const worker = createFakeWorker();

      const { exitCode } = await runGenerate(tree, ['--spec', 'art/fox.yaml'], { runWorker: worker.runWorker });

      const runDir = tree.resolve(`${DEFAULT_PARENT}/${RUN_NAME}`);
      expect(exitCode).toBe(0);
      expect(worker.requests[0]).toMatchObject({
        jobs: [
          { height: 512, output: `${runDir}/oil-1.png`, prompt: expect.stringContaining('a fox'), width: 768 },
          { output: `${runDir}/noir-1.png` },
        ],
        model: 'z-image-turbo',
      });
      expect(readRecord(runDir)).toMatchObject({
        imageToolsVersion: '9.9.9',
        modelId: 'z-image-turbo',
        spec: tree.resolve('art/fox.yaml'),
        subject: 'a fox',
      });
    });

    it('renders a literal prompt verbatim, without a style', async () => {
      using tree = createTempTree({ 'fox.yaml': spec('prompt: a fox, oil on canvas', 'seeds: [3]') });
      const worker = createFakeWorker();

      const { stderr } = await runGenerate(tree, ['--spec', 'fox.yaml'], { runWorker: worker.runWorker });

      const runDir = tree.resolve(`${DEFAULT_PARENT}/${RUN_NAME}`);
      expect(worker.requests[0]?.jobs).toMatchObject([
        { output: `${runDir}/prompt-3.png`, prompt: 'a fox, oil on canvas' },
      ]);
      expect(stderr).toContain('rendered prompt, seed 3 (1/1)');
      expect(readRecord(runDir)).toMatchObject({ images: [{ style: null }], subject: null });
    });

    it('does not derive the project name when the spec gives the output directory', async () => {
      using tree = createTempTree({ 'fox.yaml': spec('subject: a fox', 'styles: [oil]', 'output_dir: renders') });

      const { exitCode, stdout } = await runGenerate(tree, ['--spec', 'fox.yaml', '-n'], {
        readProjectName: () => {
          throw new Error('The test did not expect the project name to be read.');
        },
      });

      expect(exitCode).toBe(0);
      expect(stdout).toContain(`into ${tree.resolve(`renders/${RUN_NAME}`)}\n`);
    });

    it('resolves the paths in a spec against its directory', async () => {
      using tree = createTempTree({
        'art/fox.yaml': spec(
          'subject: a fox',
          'styles: [oil]',
          'seeds: [1]',
          'references: [scene.png]',
          'output_dir: renders',
        ),
        'art/scene.png': 'png',
      });
      const worker = createFakeWorker();

      await runGenerate(tree, ['--spec', 'art/fox.yaml'], { runWorker: worker.runWorker });

      expect(worker.requests[0]).toMatchObject({
        jobs: [{ output: tree.resolve(`art/renders/${RUN_NAME}/oil-1.png`) }],
        references: [tree.resolve('art/scene.png')],
      });
    });

    it('lets each flag override the spec value, replacing a list rather than adding to it', async () => {
      using tree = createTempTree({
        'art/fox.yaml': spec(
          'subject: a fox',
          'styles: [oil]',
          'seeds: [1, 2]',
          'size: 768x512',
          'output_dir: renders',
        ),
      });
      const worker = createFakeWorker();

      await runGenerate(
        tree,
        [
          'a hare',
          '--spec',
          'art/fox.yaml',
          '-s',
          'noir',
          '--seed',
          '7',
          '--size',
          '512x512',
          '-m',
          'z-image-turbo',
          '-o',
          'out',
        ],
        { runWorker: worker.runWorker },
      );

      expect(worker.requests[0]).toMatchObject({
        jobs: [
          {
            height: 512,
            output: tree.resolve(`out/${RUN_NAME}/noir-7.png`),
            prompt: expect.stringContaining('a hare'),
            width: 512,
          },
        ],
        model: 'z-image-turbo',
      });
      expect(worker.requests[0]?.jobs).toHaveLength(1);
    });

    it('prints the plan from the spec under --dry-run and renders nothing', async () => {
      using tree = createTempTree({ 'fox.yaml': spec('subject: a fox', 'styles: [oil]', 'seeds: [1]') });

      const { exitCode, stdout } = await runGenerate(tree, ['--spec', 'fox.yaml', '--dry-run']);

      expect(exitCode).toBe(0);
      expect(stdout).toContain('oil, seed 1 -> oil-1.png\n  prompt: a Dutch Golden Age oil painting of a fox');
      expect(readdirSync(tree.resolve('.'))).toStrictEqual(['fox.yaml']);
    });

    it.each([
      {
        label: 'a spec written for another version',
        files: { 'fox.yaml': ['image_tools_version: 0.2.1', 'prompt: a fox'].join('\n') },
        args: ['--spec', 'fox.yaml'],
        expected: (root: string) =>
          `${root}/fox.yaml is written for image-tools 0.2.1, not 9.9.9; run it with pnpm dlx @williamthorsen/image-tools@0.2.1 generate --spec ${root}/fox.yaml, or change its image_tools_version`,
      },
      {
        label: 'an invalid spec, with every problem',
        files: { 'fox.yaml': spec('prompt: a fox', 'seeds: [x]', 'size: big') },
        args: ['--spec', 'fox.yaml'],
        expected: (root: string) =>
          `the spec is invalid:\n  ${root}/fox.yaml: seeds[0]: a seed is an integer from 0 to 4294967295, not x\n  ${root}/fox.yaml: size: a size is WIDTHxHEIGHT in positive multiples of 32, such as 1024x768, not big`,
      },
      {
        label: 'a spec that does not exist',
        files: {},
        args: ['--spec', 'absent.yaml'],
        expected: (root: string) => `--spec ${root}/absent.yaml: cannot read the file (ENOENT)`,
      },
      {
        label: '--style with a literal prompt',
        files: { 'fox.yaml': spec('prompt: a fox') },
        args: ['--spec', 'fox.yaml', '--style', 'oil'],
        expected: () => 'the spec gives a literal prompt, which takes neither a subject nor --style',
      },
      {
        label: 'neither a subject nor a spec',
        files: {},
        args: ['--style', 'oil'],
        expected: () => 'the subject is required; name what to render, or give --spec',
      },
    ])('exits 2 for $label', async ({ args, expected, files }) => {
      using tree = createTempTree(files);

      const { exitCode, stderr, stdout } = await runGenerate(tree, args);

      expect(exitCode).toBe(2);
      expect(stdout).toBe('');
      expect(stderr).toContain(`thor-image: ${expected(tree.resolve('.'))}`);
    });
  });

  describe('when rendering cannot run or fails', () => {
    it('refuses to render on a machine other than Apple Silicon', async () => {
      using tree = createTempTree({});

      const { exitCode, stderr } = await runGenerate(tree, ['a fox', '--style', 'oil'], {
        arch: 'x64',
        platform: 'linux',
      });

      expect(exitCode).toBe(1);
      expect(stderr).toBe('thor-image: mflux renders on Apple Silicon (darwin on arm64) only, not linux on x64\n');
    });

    it('exits 127 when uv is not on PATH', async () => {
      using tree = createTempTree({});

      const { exitCode, stderr } = await runGenerate(tree, ['a fox', '--style', 'oil'], {
        runWorker: createFakeWorker({ outcome: { ok: false, kind: 'missing-uv' } }).runWorker,
      });

      expect(exitCode).toBe(127);
      expect(stderr).toContain('uv is not on PATH; install it with brew install uv');
      expect(readdirSync(tree.resolve(DEFAULT_PARENT))).toStrictEqual([]);
    });

    it('records the images that completed and the job that failed', async () => {
      using tree = createTempTree({});

      const { exitCode, stderr } = await runGenerate(
        tree,
        ['a fox', '--style', 'oil', '--style', 'noir', '--seed', '1'],
        { runWorker: createFakeWorker({ failAt: 1 }).runWorker },
      );

      const runDir = tree.resolve(`${DEFAULT_PARENT}/${RUN_NAME}`);
      expect(exitCode).toBe(1);
      expect(stderr).toContain(
        `thor-image: image 2 failed: out of memory; wrote 1 of 2 images and run.json to ${runDir}`,
      );
      expect(readRecord(runDir)).toMatchObject({
        failure: { message: 'image 2 failed: out of memory', seed: 1, style: 'noir' },
        images: [{ file: 'oil-1.png' }],
      });
    });

    it('prints the partial record on stdout under --json and still exits 1', async () => {
      using tree = createTempTree({});

      const { exitCode, stdout } = await runGenerate(
        tree,
        ['a fox', '--style', 'oil', '--style', 'noir', '--seed', '1', '--json'],
        { runWorker: createFakeWorker({ failAt: 1 }).runWorker },
      );

      expect(exitCode).toBe(1);
      expect(JSON.parse(stdout)).toStrictEqual(readRecord(tree.resolve(`${DEFAULT_PARENT}/${RUN_NAME}`)));
    });
  });

  it('lists the catalogue styles and the requirements in its help', async () => {
    using tree = createTempTree({});

    const { exitCode, stdout } = await runGenerate(tree, ['--help']);

    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/Styles:\n {2}oil engraving manuscript/);
    expect(stdout).toContain('rubberhose');
    expect(stdout).toContain('Apple Silicon and uv');
    expect(stdout).toContain(
      [
        'Models:',
        '  qwen-image-2.1-turbo  Qwen Research License; ignores negative_prompt (default)',
        '  z-image-turbo         Apache-2.0; ignores negative_prompt',
        '  qwen-image-2512       Apache-2.0; applies negative_prompt',
      ].join('\n'),
    );
    expect(stdout).toContain('--reference');
    expect(stdout).toContain('--spec <file>');
    expect(stdout).toContain('Examples:');
  });

  it('reports an invalid catalogue and exits 1', async () => {
    const stdout = createTextBuffer();
    const stderr = createTextBuffer();

    const exitCode = await run(
      ['generate', 'a fox', '--style', 'oil'],
      buildRunEffects({
        readCatalogue: () => ({ ok: false, problems: ['styles.yaml: entry 1: name must be a kebab-case string'] }),
      }),
      { stderr, stdout },
    );

    expect(exitCode).toBe(1);
    expect(stderr.text).toBe(
      'thor-image: the style catalogue is invalid:\n  styles.yaml: entry 1: name must be a kebab-case string\n',
    );
  });
});

// region | Helpers

/** Reads the record that a run wrote into `runDir`. */
function readRecord(runDir: string): { images: unknown[] } & Record<string, unknown> {
  const value: unknown = JSON.parse(readFileSync(`${runDir}/run.json`, 'utf8'));
  if (typeof value !== 'object' || value === null || !('images' in value) || !Array.isArray(value.images)) {
    throw new Error(`${runDir}/run.json is not a run record.`);
  }
  return { ...value, images: value.images };
}

/**
 * Runs `thor-image generate` with `args` in `tree`, with `XDG_CACHE_HOME` at the tree's `cache`, collecting what it
 * writes to each stream.
 */
async function runGenerate(
  tree: TempTree,
  args: string[],
  overrides: Partial<RunEffects> = {},
): Promise<{ exitCode: number; stderr: string; stdout: string }> {
  const stdout = createTextBuffer();
  const stderr = createTextBuffer();
  const effects = buildRunEffects({
    cwd: tree.resolve('.'),
    env: { PATH: '/usr/bin', XDG_CACHE_HOME: tree.resolve('cache') },
    ...overrides,
  });
  const exitCode = await run(['generate', ...args], effects, { stderr, stdout });
  return { exitCode, stderr: stderr.text, stdout: stdout.text };
}

/** Returns the text of a spec for the version that the test effects report, with `lines` after it. */
function spec(...lines: string[]): string {
  return ['image_tools_version: "9.9.9"', ...lines].join('\n');
}

// endregion | Helpers
