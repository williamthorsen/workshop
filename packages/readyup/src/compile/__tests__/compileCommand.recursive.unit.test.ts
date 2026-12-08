import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

import { captureStdio, pointCwdAt } from '@williamthorsen/toolbelt.testing';
import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { makeFixture } from '@williamthorsen/toolbelt.vitest';
import { afterEach, beforeEach, describe, expect, it as baseIt, vi } from 'vitest';

const mockReaddirSync = vi.hoisted(() => vi.fn());

// Intercept only directory reads; the fixture still writes the temporary tree to disk.
vi.mock(import('node:fs'), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, readdirSync: mockReaddirSync };
});

const mockCompileConfig = vi.hoisted(() => vi.fn<(inputPath: string, outputPath?: string) => Promise<CompileResult>>());

// The bundler and the import of its output are mocked; discovery, configs, manifests, and the drift gate read the tree.
vi.mock(import('../compileConfig.ts'), () => ({
  compileConfig: mockCompileConfig,
}));

import { getLayout, setStyle } from '../../layout/engine.ts';
import { CompileOutputSchema } from '../../schemas/compileOutputSchema.ts';
import { useFailingDirectoryRead } from '../../test-utils/useFailingDirectoryRead.ts';
import { compileCommand } from '../compileCommand.ts';
import type { CompileResult } from '../compileConfig.ts';
import { buildCompileResult, simulateCompileConfig } from '../test-utils/compile-result-fixtures.ts';
import { compile, compileForPayload, compileRaising } from '../test-utils/compile-runners.ts';
import { readTreeManifest } from '../test-utils/readTreeManifest.ts';

/** The tree swept by every test: one repository whose projects all compile, and one containing each project-level failure. */
const FIXTURE_TREE = {
  // -- A repository whose every project compiles --

  // Sweep root, authoring one kit of its own.
  'clean/package.json': JSON.stringify({ name: 'root' }),
  'clean/.readyup/kits/demo.ts': 'export default {};',

  // Three kits, never compiled, one of them below a subdirectory.
  'clean/packages/api/package.json': JSON.stringify({ name: 'api' }),
  'clean/packages/api/.readyup/kits/deploy.ts': 'export default {};',
  'clean/packages/api/.readyup/kits/ops/deploy.ts': 'export default {};',
  'clean/packages/api/.readyup/kits/smoke.ts': 'export default {};',

  // Kits since deleted, manifest left behind.
  'clean/packages/emptied/package.json': JSON.stringify({ name: 'emptied' }),
  'clean/packages/emptied/.readyup/manifest.json': JSON.stringify({ version: 1, kits: [{ name: 'gone' }] }),

  // Compiled with --skip-manifest: Kits on disk, no sources and no manifest beside them.
  'clean/packages/compiled-only/package.json': JSON.stringify({ name: 'compiled-only' }),
  'clean/packages/compiled-only/.readyup/kits/thing.js': 'export default {};',

  // A workspace with no readyup footprint at all.
  'clean/packages/plain/package.json': JSON.stringify({ name: 'plain' }),

  // Source and output directories repointed by the config.
  'clean/packages/tooling/package.json': JSON.stringify({ name: 'tooling' }),
  'clean/packages/tooling/.config/readyup.config.ts':
    "export default { compile: { srcDir: 'kit-sources', outDir: 'dist/kits' } };",
  'clean/packages/tooling/kit-sources/lint.ts': 'export default {};',

  // -- A repository containing a project-level failure of each kind --

  'faulty/package.json': JSON.stringify({ name: 'faulty' }),

  // A config that cannot be evaluated, over kits and a manifest that must be left alone.
  'faulty/packages/broken/package.json': JSON.stringify({ name: 'broken' }),
  'faulty/packages/broken/.config/readyup.config.ts': 'export default { this is not TypeScript',
  'faulty/packages/broken/.readyup/kits/probe.ts': 'export default {};',
  'faulty/packages/broken/.readyup/manifest.json': JSON.stringify({ version: 1, kits: [{ name: 'probe' }] }),

  // A compiled kit edited by hand since the manifest recorded its hash.
  'faulty/packages/drifted/package.json': JSON.stringify({ name: 'drifted' }),
  'faulty/packages/drifted/.readyup/kits/lint.ts': 'export default {};',
  'faulty/packages/drifted/.readyup/kits/lint.js': 'export default { edited: true };',
  'faulty/packages/drifted/.readyup/manifest.json': JSON.stringify({
    version: 1,
    kits: [{ name: 'lint', path: 'kits/lint.js', targetHash: '00000000' }],
  }),

  // Sorts after the broken and drifted projects, so the sweep reaching it shows that they did not end the run.
  'faulty/packages/sound/package.json': JSON.stringify({ name: 'sound' }),
  'faulty/packages/sound/.readyup/kits/ok.ts': 'export default {};',

  // A config importing a package that is not installed: Its failure carries an install hint.
  'faulty/packages/unresolved/package.json': JSON.stringify({ name: 'unresolved' }),
  'faulty/packages/unresolved/.config/readyup.config.ts': "import 'rdy-test-absent-package';\nexport default {};",
  'faulty/packages/unresolved/.readyup/kits/probe.ts': 'export default {};',

  // A directory where the manifest file belongs: Writing the manifest fails.
  'faulty/packages/unwritable/package.json': JSON.stringify({ name: 'unwritable' }),
  'faulty/packages/unwritable/.readyup/kits/audit.ts': 'export default {};',
  'faulty/packages/unwritable/.readyup/manifest.json/.keep': '',

  // -- A repository whose first kit project's kit directory cannot be read --

  'unreadable/package.json': JSON.stringify({ name: 'unreadable' }),
  'unreadable/packages/blocked/package.json': JSON.stringify({ name: 'blocked' }),
  'unreadable/packages/blocked/.readyup/kits/demo.js': 'export default {};',
  'unreadable/packages/later/package.json': JSON.stringify({ name: 'later' }),
  'unreadable/packages/later/.readyup/kits/demo.js': 'export default {};',
};

/** The warning of the unreadable kit directory in the `unreadable` repository. */
const UNREADABLE_DIR_WARNING =
  /^Warning: Cannot read \S+\/packages\/blocked\/\.readyup\/kits\. Reading the project without it\.$/m;

describe('compile --recursive', () => {
  const it = baseIt
    .extend(
      'temp',
      makeFixture(() => createTempTree(FIXTURE_TREE, { prefix: 'rdy-compile-recursive-' })),
    )
    .extend('reads', { auto: true }, ({ temp }) => useFailingDirectoryRead(mockReaddirSync, temp.dir));

  beforeEach(() => {
    mockCompileConfig.mockImplementation(simulateCompileConfig);
  });

  afterEach(() => {
    mockCompileConfig.mockReset();
    setStyle('rich');
  });

  describe('a repository whose every project compiles', () => {
    it.aroundEach(async (runTest, { temp }) => {
      using _cwd = pointCwdAt(temp.resolve('clean'));

      await runTest();
    });

    it('compiles the kits of every kit project, the sweep root first', async () => {
      const { exitCode } = await compile(['--recursive']);

      expect(exitCode).toBe(0);
      expect(compiledSources()).toStrictEqual([
        '.readyup/kits/demo.ts',
        'packages/api/.readyup/kits/deploy.ts',
        'packages/api/.readyup/kits/ops/deploy.ts',
        'packages/api/.readyup/kits/smoke.ts',
        'packages/tooling/kit-sources/lint.ts',
      ]);
    });

    it('heads each project with its paths named against the sweep root', async () => {
      const { stdout } = await compile(['--recursive']);

      expect(stdout).toContain('Compiling kits in .readyup/kits\n');
      expect(stdout).toContain('Compiling kits in packages/api/.readyup/kits\n');
      expect(stdout).toContain('Compiling kits from packages/tooling/kit-sources to packages/tooling/dist/kits\n');
    });

    it('writes each project its own manifest, with paths relative to that manifest', async ({ temp }) => {
      await compile(['--recursive']);

      expect(readTreeManifest(temp, 'clean/packages/api/.readyup/manifest.json').kits).toStrictEqual([
        expect.objectContaining({ name: 'deploy', path: 'kits/deploy.js', source: 'kits/deploy.ts' }),
        expect.objectContaining({ name: 'ops/deploy', path: 'kits/ops/deploy.js', source: 'kits/ops/deploy.ts' }),
        expect.objectContaining({ name: 'smoke', path: 'kits/smoke.js', source: 'kits/smoke.ts' }),
      ]);
      expect(readTreeManifest(temp, 'clean/.readyup/manifest.json').kits).toStrictEqual([
        expect.objectContaining({ name: 'demo' }),
      ]);
    });

    it('resolves a repointed project under its own config', async ({ temp }) => {
      await compile(['--recursive']);

      expect(mockCompileConfig).toHaveBeenCalledWith(
        expect.stringMatching(/packages\/tooling\/kit-sources\/lint\.ts$/),
        expect.stringMatching(/packages\/tooling\/dist\/kits\/lint\.js$/),
      );
      expect(existsSync(temp.resolve('clean/packages/tooling/.readyup/manifest.json'))).toBe(true);
    });

    it('seeds no manifest in a workspace with no readyup footprint', async ({ temp }) => {
      await compile(['--recursive']);

      expect(existsSync(temp.resolve('clean/packages/plain/.readyup'))).toBe(false);
    });

    it('empties the manifest of a project whose kits were all deleted', async ({ temp }) => {
      const { stdout } = await compile(['--recursive']);

      expect(readTreeManifest(temp, 'clean/packages/emptied/.readyup/manifest.json').kits).toStrictEqual([]);
      expect(stdout).toContain(
        'Source directory not found: packages/emptied/.readyup/kits; manifest now lists no kits',
      );
    });

    it('writes no manifest for a project containing compiled kits alone, and warns on each of its bundles', async ({
      temp,
    }) => {
      const { stdout, stderr } = await compile(['--recursive']);

      expect(existsSync(temp.resolve('clean/packages/compiled-only/.readyup/manifest.json'))).toBe(false);
      expect(existsSync(temp.resolve('clean/packages/compiled-only/.readyup/kits/thing.js'))).toBe(true);
      expect(stdout).toContain('No .ts files found in packages/compiled-only/.readyup/kits; manifest not written');
      expect(stdout).not.toContain('Hint:');
      expect(stderr).toContain(
        'Warning: thing.js in packages/compiled-only/.readyup/kits is not recorded in the manifest, and no source compiles to it.',
      );
    });

    it('omits the next-step hint from the payload, though a project has neither kit sources nor a manifest', async () => {
      await expect(compileForPayload(['--recursive'])).resolves.not.toHaveProperty('hint');
    });

    it('prints no closing problems line when every project passed', async () => {
      const { stdout } = await compile(['--recursive']);

      expect(stdout).not.toContain('Problems in');
    });

    it('fails the run on a kit that fails in one project, and still compiles the projects after it', async () => {
      mockCompileConfig.mockImplementation((inputPath, outputPath) =>
        inputPath.endsWith('deploy.ts')
          ? Promise.reject(new Error('bundle failed'))
          : buildCompileResult(inputPath, { outputPath }),
      );

      const { exitCode, stdout, stderr } = await compile(['--recursive']);

      expect(exitCode).toBe(1);
      expect(compiledSources()).toContain('packages/tooling/kit-sources/lint.ts');
      expect(stderr).toContain('rdy: cannot compile packages/api/.readyup/kits/deploy.ts: bundle failed');
      expect(stdout).toContain('\nProblems in 1 of 5 projects: packages/api\n');
    });

    describe('under --json', () => {
      it('names the project of every kit, and reports every visited project', async () => {
        const payload = CompileOutputSchema.parse(await compileForPayload(['--recursive']));

        expect(payload).toStrictEqual({
          schemaVersion: 1,
          passed: true,
          kits: [
            { name: 'demo', project: '.', status: 'compiled' },
            { name: 'deploy', project: 'packages/api', status: 'compiled' },
            { name: 'ops/deploy', project: 'packages/api', status: 'compiled' },
            { name: 'smoke', project: 'packages/api', status: 'compiled' },
            { name: 'lint', project: 'packages/tooling', status: 'compiled' },
          ],
          projects: [
            { project: '.', passed: true },
            { project: 'packages/api', passed: true },
            { project: 'packages/compiled-only', passed: true },
            { project: 'packages/emptied', passed: true },
            { project: 'packages/tooling', passed: true },
          ],
          warnings: [
            {
              code: 'bundle-unrecorded',
              message:
                'thing.js in packages/compiled-only/.readyup/kits is not recorded in the manifest, and no source compiles to it.',
              remedy: 'Delete it if its kit was removed.',
            },
          ],
        });
      });

      it('keeps human output off stdout', async () => {
        const { stdout, stderr } = await compile(['--recursive', '--json']);

        expect(CompileOutputSchema.safeParse(JSON.parse(stdout)).success).toBe(true);
        expect(stderr).toContain('Compiling kits in packages/api/.readyup/kits');
      });

      it('collects the warnings raised by kits across projects, naming paths against the sweep root', async () => {
        mockCompileConfig.mockImplementation(async (inputPath, outputPath) => {
          const result = await buildCompileResult(inputPath, { outputPath });
          if (!inputPath.endsWith('demo.ts') && !inputPath.endsWith('deploy.ts')) return result;

          const source = realpathSync(inputPath);
          // Each kit is at `.readyup/kits/<kit>.ts` below its project's `package.json`.
          return {
            ...result,
            inlinedJson: [{ importers: [source], path: path.resolve(source, '../../../package.json') }],
          };
        });

        const payload = CompileOutputSchema.parse(await compileForPayload(['--recursive']));

        expect(payload.passed).toBe(true);
        expect(payload.warnings?.map((warning) => warning.message)).toStrictEqual([
          expect.stringContaining('kit "demo" bundles all of package.json, imported by .readyup/kits/demo.ts,'),
          expect.stringContaining(
            'kit "deploy" bundles all of packages/api/package.json, imported by packages/api/.readyup/kits/deploy.ts,',
          ),
          expect.stringContaining(
            'kit "ops/deploy" bundles all of packages/api/.readyup/package.json, imported by ' +
              'packages/api/.readyup/kits/ops/deploy.ts',
          ),
          expect.stringContaining('thing.js in packages/compiled-only/.readyup/kits is not recorded in the manifest'),
        ]);
      });
    });
  });

  describe('a repository containing project-level failures', () => {
    it.aroundEach(async (runTest, { temp }) => {
      using _cwd = pointCwdAt(temp.resolve('faulty'));

      await runTest();
    });

    it('fails the run and reports every failing project in a closing line', async () => {
      const { exitCode, stdout } = await compile(['--recursive']);

      expect(exitCode).toBe(1);
      expect(stdout).toContain(
        '\nProblems in 4 of 5 projects: packages/broken, packages/drifted, packages/unresolved, packages/unwritable\n',
      );
    });

    it('reports a project whose config cannot be evaluated, compiling nothing in it and leaving its manifest', async ({
      temp,
    }) => {
      const manifestPath = temp.resolve('faulty/packages/broken/.readyup/manifest.json');
      const manifestBefore = readFileSync(manifestPath, 'utf8');

      const { stderr } = await compile(['--recursive']);

      expect(stderr).toMatch(/^rdy: packages\/broken: .+$/m);
      expect(compiledSources().some((source) => source.startsWith('packages/broken/'))).toBe(false);
      expect(readFileSync(manifestPath, 'utf8')).toBe(manifestBefore);
    });

    it("writes the hint of a project's config failure beneath its error line", async () => {
      const { stderr } = await compile(['--recursive']);

      const hintLine = readLineAfter(stderr, "rdy: packages/unresolved: Cannot resolve 'rdy-test-absent-package'");
      expect(hintLine).toContain(getLayout().formatHint('Install it with: '));
      expect(hintLine).toContain('rdy-test-absent-package');
      expect(readLineAfter(stderr, 'rdy: packages/broken: ')).not.toContain(getLayout().formatHint(''));
    });

    it('skips a drifted kit and counts it against the run', async () => {
      const { stdout } = await compile(['--recursive']);

      expect(stdout).toContain('drift in lint.js: expected 00000000');
      expect(compiledSources()).not.toContain('packages/drifted/.readyup/kits/lint.ts');
    });

    it('reports a project whose manifest cannot be written, and still compiles the projects before it', async () => {
      const { stderr } = await compile(['--recursive']);

      expect(stderr).toMatch(/^rdy: packages\/unwritable: Cannot write manifest: .+$/m);
      expect(compiledSources()).toContain('packages/sound/.readyup/kits/ok.ts');
    });

    it('reports each failure against its project under --json', async () => {
      const payload = CompileOutputSchema.parse(await compileForPayload(['--recursive']));

      expect(payload.passed).toBe(false);
      expect(payload.kits).toContainEqual(
        expect.objectContaining({ name: 'lint', project: 'packages/drifted', status: 'skipped' }),
      );
      expect(payload.projects).toStrictEqual([
        { project: 'packages/broken', passed: false, error: expect.any(String) },
        { project: 'packages/drifted', passed: false },
        { project: 'packages/sound', passed: true },
        { project: 'packages/unresolved', passed: false, error: expect.stringContaining('rdy-test-absent-package') },
        { project: 'packages/unwritable', passed: false, error: expect.stringContaining('Cannot write manifest') },
      ]);
    });
  });

  describe('a repository containing a directory that discovery cannot read', () => {
    it.aroundEach(async (runTest, { temp }) => {
      using _cwd = pointCwdAt(temp.resolve('unreadable'));

      await runTest();
    });

    it('warns of the directory and sweeps on without it', async ({ reads }) => {
      reads.failReadOf('unreadable/packages/blocked/.readyup/kits', 'EACCES');

      const { stderr, stdout } = await compile(['--recursive']);

      expect(stderr).toMatch(UNREADABLE_DIR_WARNING);
      expect(stdout).toContain('packages/later');
    });

    it('writes the warning ahead of a failure that ends the sweep', async ({ reads }) => {
      reads.failReadOf('unreadable/packages/blocked/.readyup/kits', 'EACCES');
      reads.failReadOf('unreadable/packages/later/.readyup/kits', 'EMFILE');
      using io = captureStdio();

      await expect(compileCommand(['--recursive'])).rejects.toThrow('read failed: EMFILE');
      expect(io.stderr).toMatch(UNREADABLE_DIR_WARNING);
    });
  });

  describe('a tree containing no kit project', () => {
    it('says so and passes', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.resolve('clean/packages/plain'));

      const { exitCode, stdout } = await compile(['--recursive']);

      expect(exitCode).toBe(0);
      expect(stdout).toBe('No kit projects found.\n');
    });

    it('emits an empty payload under --json', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.resolve('clean/packages/plain'));

      await expect(compileForPayload(['--recursive'])).resolves.toStrictEqual({
        schemaVersion: 1,
        passed: true,
        kits: [],
        projects: [],
      });
    });
  });

  describe('flag exclusivity', () => {
    it.for([
      { args: ['--recursive', 'kit.ts'], message: '--recursive and an input file are mutually exclusive' },
      { args: ['--recursive', '--output', 'out.js'], message: '--recursive and --output are mutually exclusive' },
      {
        args: ['--recursive', '--manifest', '.readyup/manifest.json'],
        message: '--recursive and --manifest are mutually exclusive',
      },
      {
        args: ['--recursive', '--config', 'custom/readyup.config.ts'],
        message: '--recursive and --config are mutually exclusive',
      },
    ])('rejects $args', async ({ args, message }) => {
      const { error } = await compileRaising(args);

      expect(error.code).toBe('usage');
      expect(error.message).toBe(message);
    });
  });
});

// region | Helpers

/** Returns the sources handed to the bundler, relative to the working directory, in the order compiled. */
function compiledSources(): string[] {
  return mockCompileConfig.mock.calls.map(([inputPath]) => path.relative(process.cwd(), inputPath));
}

/** Returns the line of `output` following the first line that starts with `prefix`. */
function readLineAfter(output: string, prefix: string): string | undefined {
  const lines = output.split('\n');
  const index = lines.findIndex((line) => line.startsWith(prefix));
  return index === -1 ? undefined : lines[index + 1];
}

// endregion | Helpers
