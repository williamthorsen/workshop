import path from 'node:path';

import { captureStdio, pointCwdAt } from '@williamthorsen/toolbelt.testing';
import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { makeFixture } from '@williamthorsen/toolbelt.vitest';
import { afterEach, describe, expect, it as baseIt, vi } from 'vitest';

import { ReportSchema } from '../../schemas/reportSchema.ts';
import { type ConfiguredSource, parseConfiguredSource } from '../../sources/parseConfiguredSource.ts';
import { createUncachedRemoteContext } from '../../test-utils/createUncachedRemoteContext.ts';
import { BOX_HEAVY_HORIZONTAL, CHECK_MARK_BUTTON, NOTEBOOK, PACKAGE } from '../../test-utils/glyphs.ts';
import type { ResolvedKitEntry } from '../ResolvedKitEntry.ts';
import { resolveKitSources } from '../resolveKitSources.ts';
import { runCommand } from '../runCommand.ts';

const it = baseIt.extend(
  'temp',
  makeFixture(() => createTempTree({}, { prefix: 'sources-run-' })),
);

/**
 * Joins `--sources` to the kits published by a configured `npm:` source, against a real fixture project.
 * The unit tests cover the expansion and the resolver separately; this locks in the seam between them:
 * that a configured package becomes a run entry with the provenance rendered by the report and the headings,
 * and that the kit name selects which of its kits run.
 */
describe('--sources run path wiring', () => {
  it.aroundEach(async (runTest, { temp }) => {
    using _cwd = pointCwdAt(temp.dir, { chdir: true });

    await runTest();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('expands a configured package into entries with its name and version', async ({ temp }) => {
    installPackage(temp, '@acme/kits', ['default'], { version: '2.1.0' });

    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('@acme/kits'),
    });

    expect(entries).toStrictEqual([
      {
        name: 'default',
        source: { path: path.join(temp.dir, 'node_modules', '@acme/kits', '.readyup', 'kits', 'default.js') },
        checklists: [],
        provenance: { kind: 'package', packageName: '@acme/kits', version: '2.1.0', source: 'npm:@acme/kits' },
      },
    ]);
  });

  it('runs only the default kit when the invocation names none', async ({ temp }) => {
    installPackage(temp, '@acme/kits', ['default', 'preflight'], { version: '2.1.0' });

    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('@acme/kits'),
    });

    expect(entries.map((entry) => entry.name)).toStrictEqual(['default']);
  });

  it('runs a named kit from every configured package publishing it, in configured order', async ({ temp }) => {
    installPackage(temp, 'plain-kit', ['default', 'preflight']);
    installPackage(temp, '@acme/kits', ['default', 'preflight']);

    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('plain-kit', '@acme/kits'),
      kitSpecifiers: [{ kitName: 'preflight', checklists: [] }],
    });

    expect(entries.map((entry) => entry.provenance)).toStrictEqual([
      { kind: 'package', packageName: 'plain-kit', version: undefined, source: 'npm:plain-kit' },
      { kind: 'package', packageName: '@acme/kits', version: undefined, source: 'npm:@acme/kits' },
    ]);
  });

  // Selection reads names, so the manifest-less path needs no handling of its own -- but it has to resolve alike.
  it('selects by name when a package includes no manifest', async ({ temp }) => {
    installPackage(temp, 'plain-kit', ['default', 'preflight'], { hasManifest: false });

    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('plain-kit'),
    });

    expect(entries.map((entry) => entry.name)).toStrictEqual(['default']);
  });

  // There is nothing to fail, because a package publishing no `default` requires nothing of this project.
  it('skips a configured package publishing no default', async ({ temp }) => {
    installPackage(temp, 'plain-kit', ['default']);
    installPackage(temp, '@acme/kits', ['drift', 'preflight']);

    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('plain-kit', '@acme/kits'),
    });

    expect(entries.map(describeEntry)).toStrictEqual(['plain-kit:default']);
  });

  it('passes without running a kit when the selection is empty, naming the source that it left out', async ({
    temp,
  }) => {
    installPackage(temp, '@acme/kits', ['drift']);
    const { entries, unrunSources } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('@acme/kits'),
    });

    const { exitCode, stderr, stdout } = await run({ kitEntries: entries, isJson: false, unrunSources });

    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/^No kits to run: no configured source publishes a kit named "default"\./);
    expect(stderr).toContain('Warning: configured source "npm:@acme/kits" publishes no kit named "default"');
    expect(stderr).toContain('`rdy run --sources drift`');
  });

  it('reports a configured package publishing no default in the JSON warnings', async ({ temp }) => {
    installPackage(temp, 'plain-kit', ['default']);
    installPackage(temp, '@acme/kits', ['drift']);
    const { entries, unrunSources } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('plain-kit', '@acme/kits'),
    });

    const { stdout } = await run({ kitEntries: entries, isJson: true, unrunSources });

    const report = ReportSchema.parse(JSON.parse(stdout));
    expect(report.warnings).toStrictEqual([expect.objectContaining({ code: 'source-not-run' })]);
  });

  it('passes the source and version into the JSON report', async ({ temp }) => {
    installPackage(temp, '@acme/kits', ['default'], { version: '2.1.0' });
    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('@acme/kits'),
    });

    const { exitCode, stdout } = await run({ kitEntries: entries, isJson: true });

    expect(exitCode).toBe(0);
    const report = ReportSchema.parse(JSON.parse(stdout));
    expect(report.kits[0]).toMatchObject({ name: 'default', origin: { source: 'npm:@acme/kits', version: '2.1.0' } });
  });

  it('omits the version from the report when the package declares none', async ({ temp }) => {
    installPackage(temp, '@acme/kits', ['default']);
    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('@acme/kits'),
    });

    const { stdout } = await run({ kitEntries: entries, isJson: true });

    const report = ReportSchema.parse(JSON.parse(stdout));
    expect(report.kits[0]).toMatchObject({ origin: { source: 'npm:@acme/kits' } });
    expect(report.kits[0]?.origin).not.toHaveProperty('version');
  });

  it('names the readyup that compiled a package kit beside the package, not inside it', async ({ temp }) => {
    installPackage(temp, '@acme/kits', ['default'], { version: '2.1.0', readyupVersion: '0.19.2' });
    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('@acme/kits'),
    });

    const { stdout } = await run({ kitEntries: entries, isJson: true });

    const report = ReportSchema.parse(JSON.parse(stdout));
    expect(report.kits[0]).toMatchObject({ compiledWith: '0.19.2', origin: { source: 'npm:@acme/kits' } });
    expect(report.kits[0]?.origin).not.toHaveProperty('compiledWith');
  });

  // A lone dependency-provided kit is the common shape, and its package appears nowhere else on screen.
  it('heads a single package kit with the package and version in human output', async ({ temp }) => {
    installPackage(temp, '@acme/kits', ['default'], { version: '2.1.0' });
    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('@acme/kits'),
    });

    const { stdout } = await run({ kitEntries: entries, isJson: false });

    expect(stdout).toContain(`${PACKAGE} @acme/kits@2.1.0 / ${NOTEBOOK} default`);
  });

  // The defect reported by #238: Every package kit here runs one checklist, so the run tallied nothing at all.
  it('ends a multi-package run with a table covering every checklist that ran', async ({ temp }) => {
    installPackage(temp, 'plain-kit', ['default'], { version: '1.0.0' });
    installPackage(temp, '@acme/kits', ['default'], { version: '2.1.0' });
    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('plain-kit', '@acme/kits'),
    });

    const { stdout } = await run({ kitEntries: entries, isJson: false });
    const lines = stdout.trimEnd().split('\n');

    // Heading, rule, one row per checklist, rule, total, then a blank and the verdict.
    expect(lines.at(-8)).toContain('Summary');
    expect(lines.at(-6)).toContain('plain-kit@1.0.0 / default');
    expect(lines.at(-5)).toContain('@acme/kits@2.1.0 / default');
    expect(lines.at(-3)).toContain('Total: 2 passed');
    expect(lines.at(-1)).toContain('Run passed (fail-on: error)');
  });

  // Because a row is an index into the blocks above it, it repeats its heading rather than naming its own scheme.
  it('names each row by the breadcrumb heading that its block has', async ({ temp }) => {
    installPackage(temp, '@acme/kits', ['default'], { version: '2.1.0' });
    installPackage(temp, 'plain-kit', ['default'], { version: '1.0.0' });
    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('@acme/kits', 'plain-kit'),
    });

    const { stdout } = await run({ kitEntries: entries, isJson: false });
    const headings = stdout
      .matchAll(/^\u{2501}\u{2501} \u{1F4E6} (?<crumb>.+)$/gmu)
      .map((match) => (match.groups?.['crumb'] ?? '').replaceAll(/\p{Emoji_Presentation} /gu, ''))
      .toArray();

    expect(headings).toStrictEqual(['@acme/kits@2.1.0 / default', 'plain-kit@1.0.0 / default']);
    for (const heading of headings) {
      expect(stdout).toContain(`${CHECK_MARK_BUTTON} ${heading}`);
    }
  });

  // A kit that never loaded ran no checklist, and the ones that did are still worth tallying.
  it('tallies the checklists that ran beside a kit that failed to load', async ({ temp }) => {
    installPackage(temp, '@acme/kits', ['default'], { version: '2.1.0' });
    installPackage(temp, 'plain-kit', ['default'], { version: '1.0.0' });
    installPackage(temp, 'broken-kit', ['default'], { version: '3.0.0' });
    temp.write(
      path.join('node_modules', 'broken-kit', '.readyup', 'kits', 'default.js'),
      'export default { nope: true };\n',
    );
    const { entries } = await resolveKitSources({
      ...baseArgs,
      shouldSelectSources: true,
      configuredSources: buildNpmSources('@acme/kits', 'broken-kit', 'plain-kit'),
    });

    const { stdout } = await run({ kitEntries: entries, isJson: false });
    const table = stdout.split(`${BOX_HEAVY_HORIZONTAL}${BOX_HEAVY_HORIZONTAL} Summary\n`, 2)[1] ?? '';

    expect(table).toContain('@acme/kits@2.1.0 / default');
    expect(table).toContain('plain-kit@1.0.0 / default');
    expect(table).toMatch(/broken-kit@3\.0\.0 \/ default +did not load/u);
    expect(table).toContain('Total: 2 passed');
  });
});

// region | Helpers

/** Flags left at their defaults by a `--sources` invocation. */
const baseArgs = {
  filePath: undefined,
  fromValue: undefined,
  urlValue: undefined,
  kitSpecifiers: [],
  checklists: undefined,
  checklistChecks: undefined,
  isJit: false,
  internal: false,
  remote: createUncachedRemoteContext(),
};

/** Returns the configured sources naming each installed package. */
function buildNpmSources(...names: string[]): ConfiguredSource[] {
  return names.map((name) => parseConfiguredSource(`npm:${name}`));
}

/**
 * Names a run entry as the package from which it came and the kit that it runs, which is what an order
 * assertion reads.
 */
function describeEntry(entry: ResolvedKitEntry): string {
  const origin = entry.provenance?.kind === 'package' ? entry.provenance.packageName : entry.provenance?.kind;
  return `${origin}:${entry.name}`;
}

/** Installs a package publishing the named kits, each containing one passing check, under the tree. */
function installPackage(tree: TempTree, name: string, kits: string[], options: InstallPackageOptions = {}): void {
  const { hasManifest = true, readyupVersion, version } = options;
  const root = path.join('node_modules', name);
  tree.write(path.join(root, 'package.json'), JSON.stringify({ name, ...(version !== undefined && { version }) }));

  for (const kit of kits) {
    const body = `export default { checklists: [{ name: '${kit}', checks: [{ name: 'ok', check: () => true }] }] };\n`;
    const stamp = readyupVersion === undefined ? '' : `export const __readyupVersion = '${readyupVersion}';\n`;
    tree.write(path.join(root, '.readyup', 'kits', `${kit}.js`), `${stamp}${body}`);
  }
  if (hasManifest) {
    tree.write(
      path.join(root, '.readyup', 'manifest.json'),
      JSON.stringify({ version: 1, kits: kits.map((kit) => ({ name: kit })) }),
    );
  }
}

interface InstallPackageOptions {
  hasManifest?: boolean;
  readyupVersion?: string;
  version?: string;
}

/** Runs the command over the given options, returning its exit code alongside everything it wrote. */
async function run(options: Omit<Parameters<typeof runCommand>[0], 'remote'>) {
  using io = captureStdio();

  const exitCode = await runCommand({ ...options, remote: createUncachedRemoteContext() });

  return { exitCode, stdout: io.stdout, stderr: io.stderr };
}

// endregion | Helpers
