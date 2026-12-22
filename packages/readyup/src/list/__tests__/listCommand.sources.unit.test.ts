import { captureError, captureStdio, pointCwdAt } from '@williamthorsen/toolbelt.testing';
import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { makeFixture } from '@williamthorsen/toolbelt.vitest';
import { afterEach, describe, expect, it as baseIt, vi } from 'vitest';

const mockLoadConfig = vi.hoisted(() => vi.fn());

vi.mock(import('../../remote/resolveGitHubToken.ts'), () => ({
  resolveGitHubToken: () => undefined,
}));

// Only the config is mocked; discovery, resolution, and kit expansion all read the temporary tree.
vi.mock(import('../../config/loadConfig.ts'), async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../config/loadConfig.ts')>();
  return { DEFAULT_CONFIG: actual.DEFAULT_CONFIG, loadConfig: mockLoadConfig };
});

import { RdyError } from '../../errors/RdyError.ts';
import { ListOutputSchema } from '../../schemas/listOutputSchema.ts';
import { parseConfiguredSource } from '../../sources/parseConfiguredSource.ts';
import {
  BOX_HEAVY_HORIZONTAL,
  CLIPBOARD,
  GLOBE_WITH_MERIDIANS,
  MIDDLE_DOT,
  NOTEBOOK,
  PACKAGE,
} from '../../test-utils/glyphs.ts';
import { mockResponse } from '../../test-utils/mockResponse.ts';
import { listCommand } from '../listCommand.ts';
import { findPackageCommand } from '../test-utils/findPackageCommand.ts';

const it = baseIt.extend(
  'temp',
  makeFixture(() =>
    createTempTree(
      {
        // Declares two of the three installed publishers; `hidden-kit` is reachable by resolution alone.
        'package.json': JSON.stringify({
          name: 'consumer',
          dependencies: { '@acme/kits': '1.0.0' },
          devDependencies: { 'plain-kit': '0.4.0' },
        }),

        'node_modules/@acme/kits/package.json': JSON.stringify({ name: '@acme/kits', version: '2.1.0' }),
        'node_modules/@acme/kits/.readyup/kits/default.js': 'export default {};',
        'node_modules/@acme/kits/.readyup/kits/drift.js': 'export default {};',
        'node_modules/@acme/kits/.readyup/manifest.json': JSON.stringify({
          version: 1,
          kits: [
            { name: 'default', description: 'Dependency drift', checklists: ['lockfile', 'ranges'] },
            { name: 'drift' },
          ],
        }),

        'node_modules/hidden-kit/package.json': JSON.stringify({ name: 'hidden-kit', version: '3.0.0' }),
        'node_modules/hidden-kit/.readyup/kits/audit.js': 'export default {};',

        'node_modules/plain-kit/package.json': JSON.stringify({ name: 'plain-kit', version: '0.4.0' }),
        'node_modules/plain-kit/.readyup/kits/smoke.js': 'export default {};',
      },
      { prefix: 'rdy-sources-' },
    ),
  ),
);

describe('list --sources', () => {
  it.aroundEach(async (runTest, { temp }) => {
    using _cwd = pointCwdAt(temp.dir);

    configurePackages([]);
    await runTest();
  });

  describe('rendering', () => {
    it('heads one block per kit-publishing dependency, alphabetically', async () => {
      const { exitCode, stdout } = await list(['--sources']);

      expect(exitCode).toBe(0);
      expect(headings(stdout)).toStrictEqual([
        `@acme/kits@2.1.0 ${MIDDLE_DOT} not listed in the readyup config`,
        `plain-kit@0.4.0 ${MIDDLE_DOT} not listed in the readyup config`,
      ]);
    });

    // Discovery reads the declared dependencies, so only the config names this one.
    it('reports a configured package declared by no dependency field', async () => {
      configurePackages(['npm:hidden-kit']);

      const { stdout } = await list(['--sources']);

      expect(headings(stdout)).toContain('hidden-kit@3.0.0');
      expect(stdout).toContain(`${NOTEBOOK} audit`);
    });

    it('shows the kits of a package omitted by the config, not only its name', async () => {
      const { stdout } = await list(['--sources']);

      expect(stdout).toContain(`${NOTEBOOK} default ${MIDDLE_DOT} Dependency drift`);
      expect(stdout).toContain(`${NOTEBOOK} drift`);
    });

    it('nests the checklists recorded by a publisher beneath their kit', async () => {
      const { stdout } = await list(['--sources']);

      expect(stdout).toContain(`Dependency drift\n   ${CLIPBOARD} lockfile\n   ${CLIPBOARD} ranges\n${NOTEBOOK} drift`);
    });

    // The hint tells the reader whether a `--sources` run would include the package.
    it('hints a configured package with the run that includes it and an unconfigured one with its source', async () => {
      configurePackages(['npm:@acme/kits']);

      const { stdout } = await list(['--sources']);

      expect(findPackageCommand(stdout, '@acme/kits@2.1.0')).toBe('   To run: rdy run --sources [<kit>]');
      expect(findPackageCommand(stdout, 'plain-kit@0.4.0')).toBe(
        '   To run: rdy run --from npm:plain-kit <kit>[:<checklist>,...]',
      );
    });

    it('marks an unconfigured package and leaves a configured one unmarked', async () => {
      configurePackages(['npm:@acme/kits']);

      const { stdout } = await list(['--sources']);

      expect(headings(stdout)).toStrictEqual([
        '@acme/kits@2.1.0',
        `plain-kit@0.4.0 ${MIDDLE_DOT} not listed in the readyup config`,
      ]);
    });

    it('omits the project’s own kits, which belong to the plain listing', async () => {
      const { stdout } = await list(['--sources']);

      expect(stdout).not.toContain('Internal');
      expect(stdout).not.toContain('Compiled');
      expect(stdout).not.toContain('Available');
    });

    it('warns and omits a configured source that cannot be resolved', async () => {
      configurePackages(['npm:absent-package']);

      const { exitCode, stdout, stderr } = await list(['--sources']);

      expect(exitCode).toBe(0);
      expect(stderr).toContain('Configured source "npm:absent-package" was not found');
      expect(stdout).not.toContain('absent-package');
    });
  });

  describe('a configured repository', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const MANIFEST_URL = 'https://raw.githubusercontent.com/acme/.github/main/.readyup/manifest.json';

    it('heads its block with its spelling and the run that includes it', async () => {
      configurePackages(['github:acme/.github']);
      serveManifest(MANIFEST_URL, [{ name: 'callers', description: 'Callers of the reusable workflow' }]);

      const { stdout } = await list(['--sources']);

      expect(stdout).toContain(
        `${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} ${GLOBE_WITH_MERIDIANS} github:acme/.github\n   To run: rdy run --sources <kit>`,
      );
      expect(stdout).toContain(`callers ${MIDDLE_DOT} Callers of the reusable workflow`);
    });

    it('emits a row with its source and no path, since the kit is not on this machine', async () => {
      configurePackages(['github:acme/.github']);
      serveManifest(MANIFEST_URL, [{ name: 'callers' }]);

      const payload = await runForPayload();

      expect(findKit(payload, 'callers')).toStrictEqual({
        name: 'callers',
        kind: 'compiled',
        origin: { source: 'github:acme/.github', configured: true },
      });
    });

    it('warns naming the source when its manifest cannot be fetched, and lists the rest', async () => {
      configurePackages(['github:acme/.github']);
      serveManifest('https://example.invalid/', []);

      const { exitCode, stdout, stderr } = await list(['--sources']);

      expect(exitCode).toBe(0);
      expect(stderr).toContain('Configured source "github:acme/.github"');
      expect(stdout).toContain('@acme/kits@2.1.0');
    });
  });

  describe('JSON payload', () => {
    it('emits a row per published kit, marked with whether the config names its package', async () => {
      configurePackages(['npm:@acme/kits']);

      const payload = await runForPayload();

      expect(payload).toMatchObject({
        kits: [
          {
            name: 'default',
            kind: 'compiled',
            origin: { source: 'npm:@acme/kits', version: '2.1.0', configured: true },
          },
          { name: 'drift', kind: 'compiled', origin: { source: 'npm:@acme/kits', configured: true } },
          { name: 'smoke', kind: 'compiled', origin: { source: 'npm:plain-kit', configured: false } },
        ],
      });
    });

    it('reports the description that a publisher records, and omits the field when there is none', async () => {
      const payload = await runForPayload();

      expect(findKit(payload, 'default')).toMatchObject({ description: 'Dependency drift' });
      expect(findKit(payload, 'drift')).not.toHaveProperty('description');
    });

    it('reports the checklists that a publisher records, and omits the field when there are none', async () => {
      const payload = await runForPayload();

      expect(findKit(payload, 'default')).toMatchObject({ checklists: ['lockfile', 'ranges'] });
      expect(findKit(payload, 'drift')).not.toHaveProperty('checklists');
    });

    // Every candidate that the owner listing would name appears here as kit rows instead.
    it('emits no candidate list, since nothing is left to name separately', async () => {
      const payload = await runForPayload();

      expect(payload).not.toHaveProperty('availableSources');
    });

    it('validates against the published list schema', async () => {
      const payload = await runForPayload();

      expect(() => ListOutputSchema.parse(payload)).not.toThrow();
    });
  });

  describe('empty', () => {
    it('reports that nothing publishes kits', async () => {
      using emptyTree = createTempTree(
        { 'package.json': JSON.stringify({ name: 'bare' }) },
        { prefix: 'rdy-packages-empty-' },
      );
      using _cwd = pointCwdAt(emptyTree.dir);

      const { exitCode, stdout } = await list(['--sources']);

      expect(exitCode).toBe(0);
      expect(stdout).toContain('No installed dependency or configured source publishes kits.');
    });
  });

  describe('flag conflicts', () => {
    it('rejects --sources with --from', async () => {
      const error = await captureError(RdyError, () => listCommand(['--sources', '--from', '.']));

      expect(error.message).toBe('--sources and --from are mutually exclusive');
    });

    it('rejects --sources with --manifest', async () => {
      const error = await captureError(RdyError, () => listCommand(['--sources', '--manifest', 'x.json']));

      expect(error.message).toBe('--sources and --manifest are mutually exclusive');
    });
  });
});

// region | Helpers
/** Points the mocked config loader at the given source entries, leaving every other setting at its default. */
function configurePackages(entries: string[]): void {
  mockLoadConfig.mockResolvedValue({
    compile: { srcDir: '.readyup/kits', outDir: '.readyup/kits', include: undefined, exclude: [] },
    internal: { dir: '.', infix: undefined },
    sources: entries.map((entry) => parseConfiguredSource(entry)),
  });
}

/** Returns the payload row for the named kit, typed loosely because the payload is parsed JSON. */
function findKit(payload: unknown, name: string): unknown {
  const parsed = ListOutputSchema.parse(payload);
  return parsed.kits.find((kit) => kit.name === name);
}

/** Returns each package heading with its rule and glyph stripped, so the label alone is asserted. */
function headings(output: string): string[] {
  return output
    .split('\n')
    .filter((line) => line.startsWith(`${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} `))
    .map((line) => line.replace(`${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} ${PACKAGE}`, '').trim());
}

/** Runs the command over the given arguments, returning its exit code alongside everything it wrote. */
async function list(args: string[]) {
  using io = captureStdio();

  const exitCode = await listCommand(args);

  return { exitCode, stdout: io.stdout, stderr: io.stderr };
}

/** Runs a packages listing under `--json` and returns the payload that it emitted. */
async function runForPayload(): Promise<unknown> {
  const { stdout } = await list(['--sources', '--json']);
  return JSON.parse(stdout);
}

/** Serves one manifest URL a manifest listing the given kits, and every other URL as absent. */
function serveManifest(manifestUrl: string, kits: Array<{ name: string; description?: string }>): void {
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) =>
      Promise.resolve(
        url === manifestUrl
          ? mockResponse(JSON.stringify({ version: 1, kits }))
          : mockResponse('', { status: 404, statusText: 'Not Found' }),
      ),
    ),
  );
}
// endregion | Helpers
