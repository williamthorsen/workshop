import type { StrandedAsdfShim } from '@williamthorsen/toolbelt.nodejs/candidate';
import { describe, expect, it } from 'vitest';

import { run } from '../run.ts';
import { buildAsdfEffects, DATA_DIR } from '../test-utils/buildAsdfEffects.ts';
import { runWithBuffers } from '../test-utils/runWithBuffers.ts';

const NO_PROVIDER: StrandedAsdfShim = {
  backingPackage: 'pnpm',
  name: 'pn',
  otherProvider: undefined,
  providingVersions: ['24.18.1'],
  shimPath: `${DATA_DIR}/shims/pn`,
};

const ORPHAN: StrandedAsdfShim = {
  backingPackage: 'foo-cli',
  name: 'foo',
  otherProvider: '/opt/homebrew/bin/foo',
  providingVersions: ['22.14.0'],
  shimPath: `${DATA_DIR}/shims/foo`,
};

describe(run, () => {
  describe('asdf-shims', () => {
    it('reports a clean install on one line and exits 0', async () => {
      await expect(runAsdfShims([], [])).resolves.toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: 'nodejs 24.20.0 (asdf): no stranded shims\n',
      });
    });

    it('reports a shim with no other provider, with the commands that provide and remove it, and exits 1', async () => {
      await expect(runAsdfShims([NO_PROVIDER], [])).resolves.toStrictEqual({
        exitCode: 1,
        stderr: '',
        stdout: [
          'nodejs 24.20.0 (asdf): 1 stranded shim in /Users/me/.asdf/shims',
          '',
          'pn: stranded, no other provider on PATH',
          '  provided by nodejs 24.18.1 (npm package pnpm)',
          '  to provide it under 24.20.0:',
          '    npm install --global pnpm',
          '    asdf reshim nodejs',
          '  to remove it:',
          '    ASDF_NODEJS_VERSION=24.18.1 npm uninstall --global pnpm',
          '    asdf reshim nodejs',
          '',
        ].join('\n'),
      });
    });

    it('reports an orphan with the removal commands alone, one per providing version', async () => {
      const orphan = { ...ORPHAN, providingVersions: ['22.14.0', '20.19.0'] };

      expect((await runAsdfShims([orphan], [])).stdout).toBe(
        [
          'nodejs 24.20.0 (asdf): 1 stranded shim in /Users/me/.asdf/shims',
          '',
          'foo: orphan, shadows /opt/homebrew/bin/foo',
          '  provided by nodejs 22.14.0, 20.19.0 (npm package foo-cli)',
          '  to remove it:',
          '    ASDF_NODEJS_VERSION=22.14.0 npm uninstall --global foo-cli',
          '    ASDF_NODEJS_VERSION=20.19.0 npm uninstall --global foo-cli',
          '    asdf reshim nodejs',
          '',
        ].join('\n'),
      );
    });

    it('uses corepack rather than npm for a shim that corepack backs', async () => {
      const shim = { ...NO_PROVIDER, backingPackage: 'corepack', name: 'yarn' };

      expect((await runAsdfShims([shim], [])).stdout).toContain(
        [
          '  to provide it under 24.20.0:',
          '    corepack enable',
          '    asdf reshim nodejs',
          '  to remove it:',
          '    ASDF_NODEJS_VERSION=24.18.1 corepack disable',
          '    asdf reshim nodejs',
        ].join('\n'),
      );
    });

    it('installs corepack first when the active version lacks it, which a stranded corepack shim shows', async () => {
      const corepack = { ...NO_PROVIDER, backingPackage: 'corepack', name: 'corepack' };
      const yarn = { ...NO_PROVIDER, backingPackage: 'corepack', name: 'yarn' };

      expect((await runAsdfShims([corepack, yarn], [])).stdout).toBe(
        [
          'nodejs 24.20.0 (asdf): 2 stranded shims in /Users/me/.asdf/shims',
          '',
          'corepack: stranded, no other provider on PATH',
          '  provided by nodejs 24.18.1 (npm package corepack)',
          '  to provide it under 24.20.0:',
          '    npm install --global corepack',
          '    asdf reshim nodejs',
          '  to remove it:',
          '    ASDF_NODEJS_VERSION=24.18.1 corepack disable',
          '    asdf reshim nodejs',
          '',
          'yarn: stranded, no other provider on PATH',
          '  provided by nodejs 24.18.1 (npm package corepack)',
          '  to provide it under 24.20.0:',
          '    npm install --global corepack',
          '    asdf reshim nodejs',
          '    corepack enable',
          '    asdf reshim nodejs',
          '  to remove it:',
          '    ASDF_NODEJS_VERSION=24.18.1 corepack disable',
          '    asdf reshim nodejs',
          '',
        ].join('\n'),
      );
    });

    it('removes the executable itself when no package backs the shim, and offers no provide step', async () => {
      const shim = { ...NO_PROVIDER, backingPackage: undefined, name: 'tool' };

      expect((await runAsdfShims([shim], [])).stdout).toBe(
        [
          'nodejs 24.20.0 (asdf): 1 stranded shim in /Users/me/.asdf/shims',
          '',
          'tool: stranded, no other provider on PATH',
          '  provided by nodejs 24.18.1',
          '  to remove it:',
          '    rm /Users/me/.asdf/installs/nodejs/24.18.1/bin/tool',
          '    asdf reshim nodejs',
          '',
        ].join('\n'),
      );
    });

    it('separates several shims with a blank line and pluralizes the count', async () => {
      const { stdout } = await runAsdfShims([ORPHAN, NO_PROVIDER], []);

      expect(stdout).toMatch(/^nodejs 24\.20\.0 \(asdf\): 2 stranded shims in /);
      expect(stdout).toContain('\n\nfoo: orphan');
      expect(stdout).toContain('\n\npn: stranded');
    });

    it('passes the install and PATH through to the detection', async () => {
      let received: unknown;
      const effects = buildAsdfEffects([], ['/usr/bin', '/opt/homebrew/bin']);

      await runWithBuffers(['asdf-shims'], {
        ...effects,
        listStrandedShims: (options) => {
          received = options;
          return [];
        },
      });

      expect(received).toStrictEqual({
        dataDir: DATA_DIR,
        pathDirs: ['/usr/bin', '/opt/homebrew/bin'],
        plugin: 'nodejs',
        version: '24.20.0',
      });
    });

    it.each(['/opt/homebrew/bin/node', `${DATA_DIR}/installs/python/3.13.1/bin/node`])(
      'exits 3 with the reason on stderr when node is not an asdf nodejs install: %s',
      async (execPath) => {
        await expect(runWithBuffers(['asdf-shims'], { ...buildAsdfEffects(), execPath })).resolves.toStrictEqual({
          exitCode: 3,
          stderr: `node at ${execPath} is not an asdf nodejs install; nothing to check.\n`,
          stdout: '',
        });
      },
    );

    describe('under --json', () => {
      it('writes a clean install as one document and exits 0', async () => {
        const { exitCode, stderr, stdout } = await runWithBuffers(['asdf-shims', '--json'], buildAsdfEffects());

        expect({ exitCode, stderr }).toStrictEqual({ exitCode: 0, stderr: '' });
        expect(JSON.parse(stdout)).toStrictEqual({
          install: { dataDir: DATA_DIR, plugin: 'nodejs', version: '24.20.0' },
          outcome: 'clean',
          reason: null,
          shims: [],
        });
      });

      it('writes each stranded shim with its providers and commands, and exits 1', async () => {
        const { exitCode, stdout } = await runWithBuffers(
          ['asdf-shims', '--json'],
          buildAsdfEffects([NO_PROVIDER, ORPHAN]),
        );

        expect(exitCode).toBe(1);
        expect(JSON.parse(stdout)).toMatchObject({
          outcome: 'stranded',
          shims: [
            {
              backingPackage: 'pnpm',
              name: 'pn',
              otherProvider: null,
              provideCommands: ['npm install --global pnpm', 'asdf reshim nodejs'],
              providingVersions: ['24.18.1'],
              removeCommands: ['ASDF_NODEJS_VERSION=24.18.1 npm uninstall --global pnpm', 'asdf reshim nodejs'],
            },
            {
              backingPackage: 'foo-cli',
              name: 'foo',
              otherProvider: '/opt/homebrew/bin/foo',
              provideCommands: [],
              providingVersions: ['22.14.0'],
              removeCommands: ['ASDF_NODEJS_VERSION=22.14.0 npm uninstall --global foo-cli', 'asdf reshim nodejs'],
            },
          ],
        });
      });

      it('writes a document with the reason, keeps the reason on stderr, and exits 3 outside asdf', async () => {
        const execPath = '/usr/local/bin/node';
        const reason = `node at ${execPath} is not an asdf nodejs install; nothing to check.`;
        const { exitCode, stderr, stdout } = await runWithBuffers(['asdf-shims', '--json'], {
          ...buildAsdfEffects(),
          execPath,
        });

        expect({ exitCode, stderr }).toStrictEqual({ exitCode: 3, stderr: `${reason}\n` });
        expect(JSON.parse(stdout)).toStrictEqual({ install: null, outcome: 'not-applicable', reason, shims: [] });
      });
    });

    it('rejects a positional and an unknown option with exit 2', async () => {
      expect((await runWithBuffers(['asdf-shims', 'extra'], buildAsdfEffects())).exitCode).toBe(2);
      await expect(runWithBuffers(['asdf-shims', '--all'], buildAsdfEffects())).resolves.toMatchObject({
        exitCode: 2,
        stderr: expect.stringContaining("Try 'thor-node asdf-shims --help'."),
      });
    });
  });
});

// region | Helpers

/** Runs `asdf-shims` under effects whose detection returns the given shims. */
function runAsdfShims(shims: StrandedAsdfShim[], pathDirs: string[]) {
  return runWithBuffers(['asdf-shims'], buildAsdfEffects(shims, pathDirs));
}

// endregion | Helpers
