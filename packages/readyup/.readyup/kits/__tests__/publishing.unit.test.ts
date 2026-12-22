import { mkdirSync } from 'node:fs';
import path from 'node:path';

import { pointCwdAt } from '@williamthorsen/toolbelt.testing';
import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { makeFixture } from '@williamthorsen/toolbelt.vitest';
import { describe, expect, it as baseIt } from 'vitest';

import type { RdyCheck, RdyKit, RdyResult } from '../../../src/kits/types.ts';
import { README_CODE_POINT_LIMIT } from '../checks/describeReadmeSize.ts';
import { pickResult, runChecklist } from '../test-utils/checklist-results.ts';
import { loadOwnKit } from '../test-utils/loadOwnKit.ts';
import {
  FIXTURE_INLINED_MODULE_PATH,
  FIXTURE_KITS_DIR,
  withInputs,
  writeKit,
  writeKitManifest,
  writeModuleInput,
  writePackageJson,
  writeReadme,
} from '../test-utils/project-fixture.ts';

const GRINNING_FACE = '\u{1F600}';

/** Bundle reaching for a package that only the publishing project has installed. */
const LEAKY_BUNDLE = 'import picomatch from "picomatch";\nexport default { checklists: [] };\n';

const it = baseIt.extend(
  'temp',
  makeFixture(() => createTempTree({}, { prefix: 'kit-publishing-' })),
);

/**
 * Covers the `publishing` kit that readyup publishes, against fixture projects in a temp directory.
 *
 * Each test builds the package that it wants judged -- its `files` allowlist, its manifest, its
 * bundles -- and moves there before loading the kit, because the kit runs every check relative to the
 * working directory.
 */
describe('publishing kit', () => {
  describe('packaging', () => {
    it('passes a package whose allowlist includes the kit directory', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePublishablePackage(temp.dir);

      const results = await runPackaging();

      expect(results.map((result) => result.status)).toStrictEqual(['passed', 'passed', 'passed', 'passed', 'passed']);
    });

    // Nothing is held back, so nothing has to be listed.
    it('accepts a package that declares no allowlist', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePublishablePackage(temp.dir, {});

      const results = await runPackaging();

      expect(pickResult(results, 'allowlist')).toMatchObject({ status: 'passed' });
    });

    it('accepts an allowlist naming the package root', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePublishablePackage(temp.dir, { files: ['.'] });

      const results = await runPackaging();

      expect(pickResult(results, 'allowlist')).toMatchObject({ status: 'passed', detail: '"files" lists .' });
    });

    // The check has to read these as the same entry, because npm does.
    it('accepts the kit directory however it is spelled', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePublishablePackage(temp.dir, { files: ['./.readyup/'] });

      const results = await runPackaging();

      expect(pickResult(results, 'allowlist')).toMatchObject({ status: 'passed', detail: '"files" lists .readyup' });
    });

    it('reports an allowlist that omits the kit directory', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePublishablePackage(temp.dir, { files: ['dist'] });

      const results = await runPackaging();

      expect(pickResult(results, 'allowlist')).toMatchObject({
        status: 'failed',
        detail: expect.stringContaining('.readyup'),
      });
    });

    it('reports an allowlist that is not a list', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePublishablePackage(temp.dir, { files: '.readyup' });

      const results = await runPackaging();

      expect(pickResult(results, 'allowlist')).toMatchObject({ status: 'failed', detail: '"files" is not an array' });
    });

    it('reports a package with no manifest of record', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writeKitManifest(temp.dir, [writeKit(temp.dir, 'default')]);

      const results = await runPackaging();

      expect(pickResult(results, 'allowlist')).toMatchObject({
        status: 'failed',
        detail: 'package.json is missing or unreadable',
      });
    });

    // A tarball without it publishes kits that no consumer can discover without running them.
    it('reports a missing manifest', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePackageJson(temp.dir, { files: ['.readyup'] });
      writeKit(temp.dir, 'default');

      const results = await runPackaging();

      expect(pickResult(results, 'manifest.json')).toMatchObject({ status: 'failed' });
    });

    // `rdy run --sources --all` runs this kit in every project, and one that defines no kits publishes none.
    it('skips the kit-set checks for a project that defines no kits', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePackageJson(temp.dir, { files: ['dist'] });

      const results = await runPackaging();

      expect(describeKitSetResults(results)).toStrictEqual(
        Array.from({ length: 3 }, () => ({ status: 'skipped', detail: 'This project defines no kits' })),
      );
      expect(pickResult(results, 'recorded kit')).toMatchObject({ status: 'passed' });
      expect(pickResult(results, 'README')).toMatchObject({ status: 'passed' });
    });

    // A project running its kits with `--jit` has kit sources and publishes no bundle.
    it('skips the kit-set checks for a project that compiles nothing', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePackageJson(temp.dir, { files: ['dist'] });
      mkdirSync(path.join(temp.dir, FIXTURE_KITS_DIR), { recursive: true });

      const results = await runPackaging();

      expect(describeKitSetResults(results)).toStrictEqual(
        Array.from({ length: 3 }, () => ({ status: 'skipped', detail: 'There are no compiled kits' })),
      );
      expect(pickResult(results, 'recorded kit')).toMatchObject({ status: 'passed' });
      expect(pickResult(results, 'README')).toMatchObject({ status: 'passed' });
    });

    // Publishing only named kits is legitimate, but a consumer's first invocation is a bare one.
    it('reports a missing default kit without blocking the publish', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePublishablePackage(temp.dir, { files: ['.readyup'] }, 'release');

      const results = await runPackaging();

      expect(pickResult(results, 'default.js')).toMatchObject({ status: 'failed', severity: 'warn' });
    });

    // A consumer composes the path from the kit's name and never reads the one that the manifest
    // recorded, so a bundle compiled elsewhere is listable and unloadable.
    it('reports a kit recorded away from the path by which a consumer loads it', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      const entry = writeKit(temp.dir, 'default');
      writePackageJson(temp.dir, { files: ['.readyup'] });
      writeKitManifest(temp.dir, [{ ...entry, path: path.join('kits', 'nested', 'default.js') }]);

      const results = await runPackaging();

      expect(pickResult(results, 'under its own name')).toMatchObject({
        status: 'failed',
        detail: `The manifest records default at ${path.join('.readyup', 'kits', 'nested', 'default.js')}`,
      });
    });

    describe('README size', () => {
      it('passes a README of exactly the limit', async ({ temp }) => {
        using _cwd = pointCwdAt(temp.dir, { chdir: true });

        writePublishablePackage(temp.dir);
        writeReadme(temp.dir, 'x'.repeat(README_CODE_POINT_LIMIT));

        const results = await runPackaging();

        expect(pickResult(results, 'code-point limit')).toMatchObject({
          status: 'passed',
          detail: 'README.md is 65,536 code points',
        });
      });

      it('reports a README one code point over the limit', async ({ temp }) => {
        using _cwd = pointCwdAt(temp.dir, { chdir: true });

        writePublishablePackage(temp.dir);
        writeReadme(temp.dir, 'x'.repeat(README_CODE_POINT_LIMIT + 1));

        const results = await runPackaging();

        expect(pickResult(results, 'code-point limit')).toMatchObject({
          status: 'failed',
          severity: 'error',
          detail: 'README.md is 65,537 code points',
        });
      });

      // The registry counts code points, so a README that is over the limit in bytes is not over it here.
      it('passes a multi-byte README that is under the limit in code points', async ({ temp }) => {
        using _cwd = pointCwdAt(temp.dir, { chdir: true });

        writePublishablePackage(temp.dir);
        writeReadme(temp.dir, GRINNING_FACE.repeat(README_CODE_POINT_LIMIT - 1));

        const results = await runPackaging();

        expect(pickResult(results, 'code-point limit')).toMatchObject({ status: 'passed' });
      });

      // The check has to measure the file that npm reads, and npm reads a Markdown README in preference
      // to a bare one.
      it('measures the Markdown README rather than a bare README', async ({ temp }) => {
        using _cwd = pointCwdAt(temp.dir, { chdir: true });

        writePublishablePackage(temp.dir);
        writeReadme(temp.dir, 'x'.repeat(README_CODE_POINT_LIMIT + 1), 'README');
        writeReadme(temp.dir, 'short');

        const results = await runPackaging();

        expect(pickResult(results, 'code-point limit')).toMatchObject({
          status: 'passed',
          detail: 'README.md is 5 code points',
        });
      });

      it('finds a README whatever the case of its name', async ({ temp }) => {
        using _cwd = pointCwdAt(temp.dir, { chdir: true });

        writePublishablePackage(temp.dir);
        writeReadme(temp.dir, 'short', 'readme.md');

        const results = await runPackaging();

        expect(pickResult(results, 'code-point limit')).toMatchObject({
          status: 'passed',
          detail: 'readme.md is 5 code points',
        });
      });

      // npm reads no README out of it, so there is nothing for the registry to truncate.
      it('ignores a lone README.txt', async ({ temp }) => {
        using _cwd = pointCwdAt(temp.dir, { chdir: true });

        writePublishablePackage(temp.dir);
        writeReadme(temp.dir, 'x'.repeat(README_CODE_POINT_LIMIT + 1), 'README.txt');

        const results = await runPackaging();

        expect(pickResult(results, 'code-point limit')).toMatchObject({
          status: 'passed',
          detail: 'The package has no README',
        });
      });

      it('passes a package with no README', async ({ temp }) => {
        using _cwd = pointCwdAt(temp.dir, { chdir: true });

        writePublishablePackage(temp.dir);

        const results = await runPackaging();

        expect(pickResult(results, 'code-point limit')).toMatchObject({
          status: 'passed',
          detail: 'The package has no README',
        });
      });
    });
  });

  describe('self-containment', () => {
    it('passes bundles importing only what the runner supplies', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePublishablePackage(temp.dir);

      const results = await runSelfContainment();

      expect(results.map(({ depth, status }) => ({ depth, status }))).toStrictEqual([
        { depth: 0, status: 'passed' },
        { depth: 1, status: 'passed' },
      ]);
    });

    it('reports a bundle reaching for a package that the consumer would have to supply', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      writePackageJson(temp.dir, { files: ['.readyup'] });
      writeKitManifest(temp.dir, [writeKit(temp.dir, 'default', { bundle: LEAKY_BUNDLE })]);

      const results = await runSelfContainment();

      expect(pickResult(results, 'imports only what the runner supplies')).toMatchObject({
        status: 'failed',
        detail: 'It imports picomatch',
      });
    });

    it('skips when the package compiles nothing', async ({ temp }) => {
      using _cwd = pointCwdAt(temp.dir, { chdir: true });

      mkdirSync(path.join(temp.dir, FIXTURE_KITS_DIR), { recursive: true });

      const results = await runSelfContainment();

      expect(results).toHaveLength(1);
      expect(results[0]).toMatchObject({ status: 'skipped', detail: 'There are no compiled kits' });
    });
  });

  // `rdy compile` records the checks that a kit declares when it loads, so they must not reflect the fixture.
  it('declares the same checks in a project with compiled kits as in an empty one', async ({ temp }) => {
    using _cwd = pointCwdAt(temp.dir, { chdir: true });

    const emptyChecks = listDeclaredCheckNames(await loadOwnKit('publishing'));
    writePublishablePackage(temp.dir);
    writeKit(temp.dir, 'legacy');

    expect(listDeclaredCheckNames(await loadOwnKit('publishing'))).toStrictEqual(emptyChecks);
  });

  // A published stale kit contains checks that do not describe the package that contains them, which
  // is the failure that this kit exists to stop -- so it blocks whereas `default` only advises.
  it('blocks on a kit compiled from a source that has since moved on', async ({ temp }) => {
    using _cwd = pointCwdAt(temp.dir, { chdir: true });

    writePackageJson(temp.dir, { files: ['.readyup'] });
    const entry = writeKit(temp.dir, 'default');
    writeKitManifest(temp.dir, [{ ...entry, sourceHash: '0badcafe' }]);

    const results = await runChecklist(await loadOwnKit('publishing'), 'freshness');

    expect(pickResult(results, 'Its source')).toMatchObject({ status: 'failed', severity: 'error' });
  });

  // A consumer can still load an unrecorded bundle by name from the published package.
  it('blocks on a bundle that the manifest does not record', async ({ temp }) => {
    using _cwd = pointCwdAt(temp.dir, { chdir: true });

    writePackageJson(temp.dir, { files: ['.readyup'] });
    writeKitManifest(temp.dir, [writeKit(temp.dir, 'default')]);
    writeKit(temp.dir, 'legacy');

    const results = await runChecklist(await loadOwnKit('publishing'), 'freshness');

    expect(pickResult(results, 'Every compiled kit is recorded')).toMatchObject({
      status: 'failed',
      severity: 'error',
    });
  });

  // A module inlined by the bundle is as much a part of what a consumer runs as the kit source is, and
  // neither recorded hash describes it.
  it('blocks on a kit whose inlined module has since moved on', async ({ temp }) => {
    using _cwd = pointCwdAt(temp.dir, { chdir: true });

    writePackageJson(temp.dir, { files: ['.readyup'] });
    const entry = writeKit(temp.dir, 'default');
    const helper = writeModuleInput(temp.dir, FIXTURE_INLINED_MODULE_PATH, 'export const helper = 1;\n');
    writeKitManifest(temp.dir, [withInputs(entry, helper)]);
    writeModuleInput(temp.dir, FIXTURE_INLINED_MODULE_PATH, 'export const helper = 2;\n');

    const results = await runChecklist(await loadOwnKit('publishing'), 'freshness');

    expect(pickResult(results, 'Everything it inlined')).toMatchObject({ status: 'failed', severity: 'error' });
  });
});

// region | Helpers

/** Reduces the results of the checks about the kit set (allowlist, manifest, `default` bundle) to status and detail. */
function describeKitSetResults(results: RdyResult[]): Array<Pick<RdyResult, 'detail' | 'status'>> {
  return ['allowlist', 'manifest.json', 'default.js'].map((name) => {
    const { detail, status } = pickResult(results, name);
    return { status, detail };
  });
}

/** Returns a check's name followed by the names of its declared dependents, depth-first. */
function flattenCheckNames(check: RdyCheck): string[] {
  const children = Array.isArray(check.checks) ? check.checks : [];
  return [check.name, ...children.flatMap(flattenCheckNames)];
}

/** Returns each checklist's declared check names, depth-first, leaving every builder uncalled. */
function listDeclaredCheckNames(kit: RdyKit): string[][] {
  return kit.checklists.map((checklist) =>
    ('checks' in checklist ? checklist.checks : checklist.groups.flat()).flatMap(flattenCheckNames),
  );
}

/** Runs the `packaging` checklist against the fixture as it now stands. */
async function runPackaging(): Promise<RdyResult[]> {
  return runChecklist(await loadOwnKit('publishing'), 'packaging');
}

/** Runs the `self-containment` checklist against the fixture as it now stands. */
async function runSelfContainment(): Promise<RdyResult[]> {
  return runChecklist(await loadOwnKit('publishing'), 'self-containment');
}

/** Writes a package that would pass, so that a test can break exactly the one thing that it is about. */
function writePublishablePackage(
  projectRoot: string,
  packageJson?: Record<string, unknown>,
  kitName = 'default',
): void {
  writePackageJson(projectRoot, packageJson ?? { files: ['.readyup'] });
  writeKitManifest(projectRoot, [writeKit(projectRoot, kitName)]);
}

// endregion | Helpers
