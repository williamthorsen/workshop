import path from 'node:path';
import process from 'node:process';

import { captureStdio, pointCwdAt } from '@williamthorsen/toolbelt.testing';
import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { makeFixture } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it as baseIt, vi } from 'vitest';

const mockLoadConfig = vi.hoisted(() => vi.fn());

// Only the config is mocked; discovery, resolution, and kit expansion all read the temporary tree.
vi.mock(import('../../config/loadConfig.ts'), async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../config/loadConfig.ts')>();
  return { ...actual, loadConfig: mockLoadConfig };
});

import { DEFAULT_CONFIG } from '../../config/loadConfig.ts';
import { ListOutputSchema } from '../../schemas/listOutputSchema.ts';
import { parseConfiguredSource } from '../../sources/parseConfiguredSource.ts';
import { FILE_FOLDER, MIDDLE_DOT, NOTEBOOK, PACKAGE } from '../../test-utils/glyphs.ts';
import { listCommand } from '../listCommand.ts';

const it = baseIt.extend(
  'temp',
  makeFixture(() =>
    createTempTree(
      {
        // The sweep root, declaring two publishers and configuring one of them.
        'package.json': JSON.stringify({
          name: 'root',
          dependencies: { '@acme/kits': '1.0.0', 'plain-kit': '0.4.0' },
        }),

        'node_modules/@acme/kits/package.json': JSON.stringify({ name: '@acme/kits', version: '2.1.0' }),
        'node_modules/@acme/kits/.readyup/kits/drift.js': 'export default {};',
        'node_modules/@acme/kits/.readyup/manifest.json': JSON.stringify({
          version: 1,
          kits: [{ name: 'drift', description: 'Dependency drift' }],
        }),

        'node_modules/plain-kit/package.json': JSON.stringify({ name: 'plain-kit', version: '0.4.0' }),
        'node_modules/plain-kit/.readyup/kits/smoke.js': 'export default {};',

        // A workspace with a publisher of its own and no readyup footprint at all. Its copy of `plain-kit`
        // is a different version from the root's, so a listing reading the root would name the wrong one.
        'packages/app/package.json': JSON.stringify({ name: 'app', dependencies: { 'plain-kit': '0.9.0' } }),
        'packages/app/node_modules/plain-kit/package.json': JSON.stringify({ name: 'plain-kit', version: '0.9.0' }),
        'packages/app/node_modules/plain-kit/.readyup/kits/smoke.js': 'export default {};',

        // A workspace depending on nothing that publishes kits.
        'packages/bare/package.json': JSON.stringify({ name: 'bare' }),
      },
      { prefix: 'rdy-recursive-packages-' },
    ),
  ),
);

describe('list --recursive --sources', () => {
  it.aroundEach(async (runTest, { temp }) => {
    using _cwd = pointCwdAt(temp.dir);

    configureProjects({ '.': ['npm:@acme/kits'] });
    await runTest();
  });

  describe('rendering', () => {
    it('reports each project as a directory heading over its kit-publishing dependencies', async () => {
      const { exitCode, stdout } = await list();

      expect(exitCode).toBe(0);
      expect(stdout.trimEnd().split('\n')).toStrictEqual([
        `${FILE_FOLDER} ./`,
        `   ${PACKAGE} @acme/kits@2.1.0`,
        '      To run: rdy run --sources <kit>',
        `      ${NOTEBOOK} drift ${MIDDLE_DOT} Dependency drift`,
        '',
        `   ${PACKAGE} plain-kit@0.4.0 ${MIDDLE_DOT} not listed in the readyup config`,
        '      To run: rdy run --from npm:plain-kit <kit>[:<checklist>,...]',
        `      ${NOTEBOOK} smoke`,
        '',
        `${FILE_FOLDER} packages/app/`,
        `   ${PACKAGE} plain-kit@0.9.0 ${MIDDLE_DOT} not listed in the readyup config`,
        '      To run: cd packages/app && rdy run --from npm:plain-kit <kit>[:<checklist>,...]',
        `      ${NOTEBOOK} smoke`,
      ]);
    });

    // The gate applied by `--recursive` belongs to the authoring axis; this axis concerns what a workspace depends on.
    it('reports a workspace with no readyup footprint of its own', async () => {
      const { stdout } = await list();

      expect(stdout).toContain(`${FILE_FOLDER} packages/app/`);
    });

    // Each workspace resolves its own copy, so the version reported is the one installed beside it.
    it('reads each workspace through its own node_modules', async () => {
      const { stdout } = await list();

      expect(stdout).toContain('plain-kit@0.9.0');
      expect(stdout).toContain('plain-kit@0.4.0');
    });

    it('omits a workspace depending on nothing that publishes kits', async () => {
      const { stdout } = await list();

      expect(stdout).not.toContain('packages/bare');
    });

    // Because configured membership is a fact about one project's config, two projects can report the same
    // package differently.
    it('marks a package against the config of the project reporting it', async () => {
      configureProjects({ '.': ['npm:@acme/kits'], 'packages/app': ['npm:plain-kit'] });

      const { stdout } = await list();

      expect(stdout).toContain(`   ${PACKAGE} plain-kit@0.9.0\n      To run: cd packages/app && rdy run --sources`);
      expect(stdout).toContain(`plain-kit@0.4.0 ${MIDDLE_DOT} not listed in the readyup config`);
    });

    it('warns of a project whose config cannot be evaluated, and reads it with default settings', async () => {
      mockLoadConfig.mockImplementation((options: { fromDir?: string } = {}) =>
        options.fromDir === path.join(process.cwd(), 'packages/app')
          ? Promise.reject(new Error('bad config'))
          : Promise.resolve({ ...DEFAULT_CONFIG }),
      );

      const { exitCode, stdout, stderr } = await list();

      expect(exitCode).toBe(0);
      expect(stdout).toContain(`${FILE_FOLDER} packages/app/`);
      expect(stderr).toBe('Warning: bad config. Reading packages/app with default settings.\n');
    });

    it('reports the empty-sweep message when no project depends on a publisher', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.resolve('packages/bare'));
      // Keyed on the directory reported by the sweep, which is `.` for whichever project the sweep starts in.
      configureProjects({});

      const { exitCode, stdout } = await list();

      expect(exitCode).toBe(0);
      expect(stdout.trimEnd()).toBe(
        'No dependency or configured source of any project below this directory publishes kits.',
      );
    });
  });

  describe('json payload', () => {
    it('identifies both the project and the publishing package on every row', async () => {
      const payload = await runForPayload();
      const parsed = ListOutputSchema.parse(payload);

      expect(parsed.schemaVersion).toBe(2);
      expect(parsed.kits.map((kit) => [kit.project, kit.origin?.source, kit.origin?.configured])).toStrictEqual([
        ['.', 'npm:@acme/kits', true],
        ['.', 'npm:plain-kit', false],
        ['packages/app', 'npm:plain-kit', false],
      ]);
    });

    // Rows key on project as well as package, so neither collapses into the other.
    it('emits one row per project for a package that two of them depend on', async () => {
      const parsed = ListOutputSchema.parse(await runForPayload());
      const smoke = parsed.kits.filter((kit) => kit.name === 'smoke');

      expect(smoke.map((kit) => kit.project)).toStrictEqual(['.', 'packages/app']);
    });

    // Every package's kits are rows of their own here. No package is left to name as a candidate.
    it('emits no candidate list', async () => {
      const parsed = ListOutputSchema.parse(await runForPayload());

      expect(parsed.availableSources).toBeUndefined();
    });
  });
});

// region | Helpers

/** Points the mocked config loader at source entries per project directory, defaulting the rest to none. */
function configureProjects(byDir: Record<string, string[]>): void {
  mockLoadConfig.mockImplementation((options: { fromDir?: string } = {}) => {
    const fromDir = options.fromDir ?? process.cwd();
    const dir = path.relative(process.cwd(), fromDir) || '.';

    return Promise.resolve({
      ...DEFAULT_CONFIG,
      sources: (byDir[dir] ?? []).map((entry) => parseConfiguredSource(entry)),
    });
  });
}

/** Runs the repo-wide dependency listing, returning its exit code alongside everything it wrote. */
async function list(args: string[] = []) {
  using io = captureStdio();

  const exitCode = await listCommand(['--recursive', '--sources', ...args]);

  return { exitCode, stdout: io.stdout, stderr: io.stderr };
}

/** Runs the listing under `--json` and returns the payload that it emitted. */
async function runForPayload(): Promise<unknown> {
  const { stdout } = await list(['--json']);
  return JSON.parse(stdout);
}

// endregion | Helpers
