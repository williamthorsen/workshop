import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockLoadConfig = vi.hoisted(() => vi.fn());
const mockCollectSourceKitNames = vi.hoisted(() => vi.fn());
const mockEnumerateKits = vi.hoisted(() => vi.fn());
const mockReadManifest = vi.hoisted(() => vi.fn());
const mockExpandConfiguredSource = vi.hoisted(() => vi.fn());
const mockDiscoverKitPackages = vi.hoisted(() => vi.fn());

vi.mock(import('../../sources/expandConfiguredSources.ts'), () => ({
  expandConfiguredSource: mockExpandConfiguredSource,
  expandConfiguredSources: vi.fn(),
}));

vi.mock(import('../../check-utils/discoverKitPackages.ts'), () => ({
  discoverKitPackages: mockDiscoverKitPackages,
}));

vi.mock(import('../../config/loadConfig.ts'), async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../config/loadConfig.ts')>();
  return {
    DEFAULT_CONFIG: actual.DEFAULT_CONFIG,
    loadConfig: mockLoadConfig,
  };
});

vi.mock(import('../enumerateKits.ts'), () => ({
  enumerateKits: mockEnumerateKits,
}));

vi.mock(import('../../compile/collectSourceKitNames.ts'), () => ({
  collectSourceKitNames: mockCollectSourceKitNames,
}));

vi.mock(import('../../manifest/readManifest.ts'), async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../manifest/readManifest.ts')>();
  return {
    ManifestNotFoundError: actual.ManifestNotFoundError,
    readManifest: mockReadManifest,
  };
});

import { ManifestNotFoundError } from '../../manifest/readManifest.ts';
import { ListOutputSchema } from '../../schemas/listOutputSchema.ts';
import type { SourceKit } from '../../sources/expandConfiguredSources.ts';
import { BOX_LIGHT_HORIZONTAL, CLIPBOARD, GLOBE_WITH_MERIDIANS, NOTEBOOK, TEST_TUBE } from '../../test-utils/glyphs.ts';
import { listCommand } from '../listCommand.ts';
import { list, listRaising } from '../test-utils/list-runners.ts';

describe(listCommand, () => {
  beforeEach(() => {
    mockLoadConfig.mockResolvedValue({
      compile: { srcDir: '.readyup/kits', outDir: '.readyup/kits', include: undefined, exclude: [] },
      internal: { dir: '.', infix: undefined },
      omittedSources: [],
      sources: [],
    });
    mockCollectSourceKitNames.mockReturnValue([]);
    mockEnumerateKits.mockReturnValue([]);
    mockReadManifest.mockReturnValue({ version: 1, kits: [] });
    mockExpandConfiguredSource.mockResolvedValue([]);
    mockDiscoverKitPackages.mockReturnValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    mockLoadConfig.mockReset();
    mockCollectSourceKitNames.mockReset();
    mockEnumerateKits.mockReset();
    mockReadManifest.mockReset();
    mockExpandConfiguredSource.mockReset();
    mockDiscoverKitPackages.mockReset();
  });

  describe('owner mode, package sections', () => {
    /** Configures one package and the kit that it publishes, alongside the packages that the config omits. */
    function configureOnePackage({ omittedSources = [] }: { omittedSources?: string[] } = {}): void {
      mockLoadConfig.mockResolvedValue({
        compile: { srcDir: '.readyup/kits', outDir: '.readyup/kits', include: undefined, exclude: [] },
        internal: { dir: '.', infix: undefined },
        omittedSources,
        sources: [{ spelling: 'npm:@acme/kits', source: { type: 'npm', name: '@acme/kits', versionSpec: undefined } }],
      });
      mockExpandConfiguredSource.mockResolvedValue([buildPackageKit({ kitName: 'drift' })]);
    }

    // A project with no kits of its own still runs its dependencies' kits, so reporting "no kits found"
    // and stopping would hide everything `rdy run --sources` would execute.
    it('reports package kits when the project has no manifest and no internal kits of its own', async () => {
      configureOnePackage();
      mockReadManifest.mockImplementation(() => {
        throw new ManifestNotFoundError('.readyup/manifest.json');
      });

      const { exitCode, stdout } = await list([]);

      expect(exitCode).toBe(0);
      expect(stdout).toContain('Configured sources');
      expect(stdout).toContain(`@acme/kits@2.1.0 / ${NOTEBOOK} drift`);
      expect(stdout).not.toContain('No kits found');
    });

    it('nests the checklists recorded by a package kit’s manifest beneath it', async () => {
      configureOnePackage();
      mockExpandConfiguredSource.mockResolvedValue([
        buildPackageKit({ kitName: 'drift', checklists: ['lockfile', 'ranges'] }),
      ]);

      const { stdout } = await list([]);

      expect(stdout).toContain(
        `@acme/kits@2.1.0 / ${NOTEBOOK} drift\n   ${CLIPBOARD} lockfile\n   ${CLIPBOARD} ranges`,
      );
    });

    it('names installed packages that publish kits omitted by the config', async () => {
      mockDiscoverKitPackages.mockReturnValue(['@acme/kits', 'plain-kit']);
      configureOnePackage();

      const { stdout } = await list([]);

      expect(stdout).toContain('Available');
      expect(stdout).toContain('plain-kit');
      // Already configured, so it belongs under Configured sources rather than as a candidate to add.
      expect(stdout.slice(stdout.indexOf('Available'))).not.toContain('@acme/kits');
    });

    it('does not propose a package that the config omits on purpose', async () => {
      mockDiscoverKitPackages.mockReturnValue(['omitted-kit', 'plain-kit']);
      configureOnePackage({ omittedSources: ['npm:omitted-kit'] });

      const { stdout } = await list(['--json']);

      const payload: unknown = JSON.parse(stdout);
      expect(payload).toMatchObject({ availableSources: ['npm:plain-kit'] });
    });

    it('passes package provenance into the JSON payload, apart from the kits that it lists', async () => {
      mockDiscoverKitPackages.mockReturnValue(['plain-kit']);
      configureOnePackage();

      const { stdout } = await list(['--json']);

      const payload: unknown = JSON.parse(stdout);
      expect(payload).toMatchObject({
        kits: [{ name: 'drift', kind: 'compiled', origin: { source: 'npm:@acme/kits', version: '2.1.0' } }],
        availableSources: ['npm:plain-kit'],
      });
    });

    it('lists a configured repository’s kits under its spelling, with no path', async () => {
      configureOnePackage();
      mockExpandConfiguredSource.mockResolvedValue([
        buildPackageKit({
          source: 'github:acme/.github',
          version: undefined,
          kitName: 'callers',
          location: { url: 'https://raw.githubusercontent.com/acme/.github/main/.readyup/kits/callers.js' },
          provenance: {
            kind: 'repository',
            host: 'github',
            owner: 'acme',
            repo: '.github',
            ref: 'main',
            source: 'github:acme/.github',
          },
        }),
      ]);

      const human = await list([]);
      const json = await list(['--json']);

      expect(human.stdout).toContain(`${GLOBE_WITH_MERIDIANS} github:acme/.github / ${NOTEBOOK} callers`);
      const [row] = ListOutputSchema.parse(JSON.parse(json.stdout)).kits;
      expect(row).toStrictEqual({
        name: 'callers',
        kind: 'compiled',
        origin: { source: 'github:acme/.github', configured: true },
      });
    });

    // The marker is always true here, because a package appears among the owner listing's rows only when it
    // is configured. Emitting it regardless spares a consumer from knowing which invocation wrote the payload.
    it('marks every package row as configured', async () => {
      configureOnePackage();

      const { stdout } = await list(['--json']);

      const payload: unknown = JSON.parse(stdout);
      expect(payload).toMatchObject({ kits: [{ origin: { configured: true } }] });
    });
  });

  describe('owner mode', () => {
    it('loads config and reads manifest for compiled kits', async () => {
      mockCollectSourceKitNames.mockReturnValue(['default']);
      mockReadManifest.mockReturnValue({
        version: 1,
        kits: [{ name: 'deploy' }],
      });

      const { exitCode, stdout } = await list([]);

      expect(exitCode).toBe(0);
      expect(mockLoadConfig).toHaveBeenCalledWith({});
      expect(mockReadManifest).toHaveBeenCalledTimes(1);
      expect(mockCollectSourceKitNames).toHaveBeenCalledWith(
        expect.stringContaining('.readyup/kits'),
        expect.objectContaining({ include: undefined, exclude: [] }),
      );
      expect(stdout).toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Uncompiled`);
      expect(stdout).toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Compiled`);
    });

    it('omits the Internal section under a config that declares no internal bucket', async () => {
      mockCollectSourceKitNames.mockReturnValue(['default']);

      const { stdout } = await list([]);

      expect(stdout).not.toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Internal`);
      expect(mockEnumerateKits).not.toHaveBeenCalled();
    });

    it('nests the checklists recorded by the manifest beneath each compiled kit', async () => {
      mockReadManifest.mockReturnValue({
        version: 1,
        kits: [{ name: 'deploy', checklists: ['build', 'release'] }],
      });

      const { stdout } = await list([]);

      expect(stdout).toContain(`${NOTEBOOK} deploy\n   ${CLIPBOARD} build\n   ${CLIPBOARD} release`);
    });

    it('nests each checklist’s recorded check names beneath it under --checks', async () => {
      mockReadManifest.mockReturnValue({
        version: 1,
        kits: [
          {
            name: 'deploy',
            checklists: ['build'],
            checklistChecks: [{ checklist: 'build', checks: ['Lockfile is current'] }],
          },
        ],
      });

      const { stdout } = await list(['--checks']);

      expect(stdout).toContain(`${NOTEBOOK} deploy\n   ${CLIPBOARD} build\n      ${TEST_TUBE} Lockfile is current`);
    });

    it('uses infix-based extension for internal kits when configured', async () => {
      mockLoadConfig.mockResolvedValue({
        compile: { srcDir: '.readyup/kits', outDir: '.readyup/kits', include: undefined, exclude: [] },
        internal: { dir: '.', infix: 'int' },
        omittedSources: [],
        sources: [],
      });
      mockEnumerateKits.mockReturnValue(['default']);

      const { exitCode } = await list([]);

      expect(exitCode).toBe(0);
      expect(mockEnumerateKits).toHaveBeenCalledWith(expect.objectContaining({ extension: '.int.ts' }));
    });

    it('renders only the Uncompiled section when manifest has no compiled kits', async () => {
      mockCollectSourceKitNames.mockReturnValue(['default']);
      mockReadManifest.mockReturnValue({ version: 1, kits: [] });

      const { exitCode, stdout } = await list([]);

      expect(exitCode).toBe(0);
      expect(stdout).toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Uncompiled`);
      expect(stdout).not.toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Compiled`);
    });

    it('names the kits of a relocated output directory rather than giving their paths', async () => {
      mockLoadConfig.mockResolvedValue({
        compile: { srcDir: 'src/kits', outDir: 'dist/kits', include: undefined, exclude: [] },
        internal: { dir: '.', infix: undefined },
        omittedSources: [],
        sources: [],
      });
      mockReadManifest.mockReturnValue({
        version: 1,
        kits: [{ name: 'deploy' }],
      });

      const { exitCode, stdout } = await list([]);

      expect(exitCode).toBe(0);
      expect(stdout).toContain(
        `${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Compiled\n   To run: rdy run <kit>[:<checklist>,...]`,
      );
      expect(stdout).not.toContain('--file');
    });

    it('prints empty-owner message when no kits exist', async () => {
      mockReadManifest.mockImplementation(() => {
        throw new ManifestNotFoundError('/fake/.readyup/manifest.json');
      });

      const { exitCode, stdout } = await list([]);

      expect(exitCode).toBe(0);
      expect(stdout).toContain('No kits found.');
    });

    it('warns and lists with default settings when config load fails', async () => {
      mockLoadConfig.mockRejectedValue(new Error('bad config'));
      mockCollectSourceKitNames.mockReturnValue(['default']);

      const { exitCode, stdout, stderr } = await list([]);

      expect(exitCode).toBe(0);
      expect(stderr).toBe('Warning: bad config. Listing with default settings.\n');
      expect(stdout).toContain('default');
    });

    it('appends a hint that the config failure has to the warning line', async () => {
      mockLoadConfig.mockRejectedValue(
        Object.assign(new Error("Cannot resolve 'some-lib' while evaluating config.ts."), {
          hint: 'Install it with: pnpm add --save-dev some-lib',
        }),
      );

      const { stderrChunks } = await list([]);

      expect(stderrChunks).toStrictEqual([
        "Warning: Cannot resolve 'some-lib' while evaluating config.ts. Listing with default settings. Install it with: pnpm add --save-dev some-lib\n",
      ]);
    });

    it('writes the warning alone for a config failure without a hint', async () => {
      mockLoadConfig.mockRejectedValue(new Error('bad config'));

      const { stderrChunks } = await list([]);

      expect(stderrChunks).toHaveLength(1);
    });

    it('does not double the period when the config failure already ends in one', async () => {
      mockLoadConfig.mockRejectedValue(new Error('bad config.'));

      const { stderr } = await list([]);

      expect(stderr).toBe('Warning: bad config. Listing with default settings.\n');
    });

    it('reports a config error when enumerateKits throws', async () => {
      const permError = Object.assign(new Error('permission denied'), { code: 'EACCES' });
      mockLoadConfig.mockResolvedValue({
        compile: { srcDir: '.readyup/kits', outDir: '.readyup/kits', include: undefined, exclude: [] },
        internal: { dir: 'internal', infix: undefined },
        omittedSources: [],
        sources: [],
      });
      mockEnumerateKits.mockImplementation(() => {
        throw permError;
      });

      const { error } = await listRaising([]);

      expect(error.code).toBe('config');
      expect(error.message).toContain('permission denied');
    });

    it('reports a config error when the source selection throws', async () => {
      mockCollectSourceKitNames.mockImplementation(() => {
        throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      });

      const { error } = await listRaising([]);

      expect(error.code).toBe('config');
      expect(error.message).toContain('permission denied');
    });

    it('writes a warning raised before the listing fails, ahead of the error', async () => {
      mockLoadConfig.mockRejectedValue(new Error('bad config'));
      mockCollectSourceKitNames.mockImplementation(() => {
        throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
      });

      const { error, stderr, stdout } = await listRaising([]);

      expect(error.code).toBe('config');
      expect(stderr).toBe('Warning: bad config. Listing with default settings.\n');
      expect(stdout).toBe('');
    });

    it('writes the warnings and then the view to stderr under --json, leaving stdout to the document', async () => {
      mockLoadConfig.mockRejectedValue(new Error('bad config'));
      mockCollectSourceKitNames.mockReturnValue(['default']);

      const { stderrChunks, stdoutChunks } = await list(['--json']);

      expect(stderrChunks[0]).toBe('Warning: bad config. Listing with default settings.\n');
      expect(stderrChunks.slice(1).join('')).toContain('default');
      expect(stdoutChunks).toHaveLength(1);
      expect(ListOutputSchema.parse(JSON.parse(stdoutChunks[0] ?? ''))).toMatchObject({ kits: [{ name: 'default' }] });
    });

    it('renders Uncompiled without Compiled when neither a manifest nor a bundle exists', async () => {
      mockCollectSourceKitNames.mockReturnValue(['default']);
      mockReadManifest.mockImplementation(() => {
        throw new ManifestNotFoundError('/fake/.readyup/manifest.json');
      });

      const { exitCode, stdout, stderr } = await list([]);

      expect(exitCode).toBe(0);
      expect(stdout).toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Uncompiled`);
      expect(stdout).not.toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Compiled`);
      expect(stderr).toBe('');
    });

    it('lists the bundles in the output directory under Compiled when there is no manifest', async () => {
      mockEnumerateKits.mockImplementation(enumerateByExtension({ '.js': ['deploy'] }));
      mockReadManifest.mockImplementation(() => {
        throw new ManifestNotFoundError('/fake/.readyup/manifest.json');
      });

      const { stdout } = await list(['--json']);

      expect(mockEnumerateKits).toHaveBeenCalledWith(
        expect.objectContaining({ dir: expect.stringMatching(/\.readyup\/kits$/), extension: '.js', recursive: true }),
      );
      expect(JSON.parse(stdout)).toStrictEqual({
        schemaVersion: 2,
        kits: [{ name: 'deploy', kind: 'compiled', path: '.readyup/kits/deploy.js' }],
      });
    });

    it('names a nested bundle by the kit that runs it when there is no manifest', async () => {
      mockEnumerateKits.mockImplementation(enumerateByExtension({ '.js': ['ops/deploy'] }));
      mockReadManifest.mockImplementation(() => {
        throw new ManifestNotFoundError('/fake/.readyup/manifest.json');
      });

      const { stdout } = await list(['--json']);

      expect(JSON.parse(stdout)).toStrictEqual({
        schemaVersion: 2,
        kits: [{ name: 'ops/deploy', kind: 'compiled', path: '.readyup/kits/ops/deploy.js' }],
      });
    });

    it('lists the bundles on disk when the manifest cannot be read, and warns', async () => {
      mockEnumerateKits.mockImplementation(enumerateByExtension({ '.js': ['deploy'] }));
      mockReadManifest.mockImplementation(() => {
        throw new Error('Manifest file contains invalid JSON: .readyup/manifest.json');
      });

      const { stdout, stderr } = await list([]);

      expect(stdout).toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Compiled`);
      expect(stdout).toContain('deploy');
      expect(stderr).toBe('Warning: Manifest file contains invalid JSON: .readyup/manifest.json\n');
    });

    it.each([
      ['dir', { dir: 'internal', infix: undefined }],
      ['infix', { dir: '.', infix: 'internal' }],
    ])('adds --internal to the internal hint when internal.%s is configured', async (_label, internal) => {
      mockLoadConfig.mockResolvedValue({
        compile: { srcDir: '.readyup/kits', outDir: '.readyup/kits', include: undefined, exclude: [] },
        internal,
        omittedSources: [],
        sources: [],
      });
      mockEnumerateKits.mockReturnValue(['default']);

      const { stdout } = await list([]);

      expect(stdout).toContain(
        `${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Internal\n   To run: rdy run --jit --internal [<kit>[:<checklist>,...]]`,
      );
    });

    it('heads the Uncompiled section with the plain --jit hint', async () => {
      mockCollectSourceKitNames.mockReturnValue(['default']);

      const { stdout } = await list([]);

      expect(stdout).toContain(
        `${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Uncompiled\n   To run: rdy run --jit [<kit>[:<checklist>,...]]`,
      );
    });

    it('writes warning to stderr when manifest read fails with non-missing-file error and sources exist', async () => {
      mockCollectSourceKitNames.mockReturnValue(['default']);
      mockReadManifest.mockImplementation(() => {
        throw new Error('Manifest file contains invalid JSON: .readyup/manifest.json');
      });

      const { exitCode, stdout, stderr } = await list([]);

      expect(exitCode).toBe(0);
      expect(stdout).toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Uncompiled`);
      expect(stdout).not.toContain(`${BOX_LIGHT_HORIZONTAL}${BOX_LIGHT_HORIZONTAL} Compiled`);
      expect(stderr).toContain('Warning:');
      expect(stderr).toContain('invalid JSON');
    });
  });
});

// region | Helpers

/** Returns a kit published by the installed `@acme/kits@2.1.0`, with the fields that the case overrides. */
function buildPackageKit(overrides: Partial<SourceKit>): SourceKit {
  return {
    source: 'npm:@acme/kits',
    version: '2.1.0',
    kitName: 'default',
    description: undefined,
    checklists: undefined,
    checklistChecks: undefined,
    location: { path: '/pkg/.readyup/kits/default.js' },
    provenance: { kind: 'package', packageName: '@acme/kits', version: '2.1.0', source: 'npm:@acme/kits' },
    ...overrides,
  };
}

/** Returns an `enumerateKits` stand-in that yields the names listed for each extension, and none for any other. */
function enumerateByExtension(namesByExtension: Record<string, string[]>) {
  return ({ extension }: { extension: string }): string[] => namesByExtension[extension] ?? [];
}

// endregion | Helpers
