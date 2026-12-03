import type { PackageManagerPin } from '@williamthorsen/toolbelt.nodejs/candidate';
import { describe, expect, it } from 'vitest';

import type { PnpmProvider } from '../resolvePnpmProvider.ts';
import { run } from '../run.ts';
import { buildAsdfEffects, COREPACK_PROVIDER, EXEC_PATH, PIN, SHIM_PATH } from '../test-utils/buildAsdfEffects.ts';
import { runWithBuffers } from '../test-utils/runWithBuffers.ts';
import type { PnpmVersionResult, ThorNodeEffects } from '../thor-node-effects.ts';

const PIN_LABEL = 'packageManager pnpm@12.4.0 in /repo/package.json';

const PLUGIN_PROVIDER: PnpmProvider = {
  kind: 'asdf-plugin',
  path: SHIM_PATH,
  toolVersions: { filePath: '/repo/.tool-versions', version: '9.0.0' },
  versions: ['9.0.0'],
};

describe(run, () => {
  describe('pnpm', () => {
    it('reports a match with the provider and exits 0', async () => {
      await expect(runPnpm({})).resolves.toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: [
          `pnpm 12.4.0 matches ${PIN_LABEL}`,
          '  pnpm on PATH: /Users/me/.asdf/shims/pnpm, corepack under nodejs 24.20.0',
          '',
        ].join('\n'),
      });
    });

    it('reports a mismatch with the repair through corepack and exits 1', async () => {
      await expect(runPnpm({ result: { version: '11.24.0' } })).resolves.toStrictEqual({
        exitCode: 1,
        stderr: '',
        stdout: [
          `pnpm 11.24.0 does not match ${PIN_LABEL}`,
          '  pnpm on PATH: /Users/me/.asdf/shims/pnpm, corepack under nodejs 24.20.0',
          '  to run the pinned version:',
          '    corepack install',
          '',
        ].join('\n'),
      });
    });

    it('repairs the asdf plugin by installing the pin and setting the entry that selects it', async () => {
      expect((await runPnpm({ provider: PLUGIN_PROVIDER, result: { version: '9.0.0' } })).stdout).toBe(
        [
          `pnpm 9.0.0 does not match ${PIN_LABEL}`,
          '  pnpm on PATH: /Users/me/.asdf/shims/pnpm, asdf pnpm plugin (selected by /repo/.tool-versions)',
          '  to run the pinned version:',
          '    asdf install pnpm 12.4.0',
          '    set pnpm 12.4.0 in /repo/.tool-versions',
          '',
        ].join('\n'),
      );
    });

    it('adds the entry to the pinned directory when none selects the plugin', async () => {
      const provider = { ...PLUGIN_PROVIDER, toolVersions: undefined };

      expect((await runPnpm({ provider, result: { version: '9.0.0' } })).stdout).toContain(
        [
          '  pnpm on PATH: /Users/me/.asdf/shims/pnpm, asdf pnpm plugin',
          '  to run the pinned version:',
          '    asdf install pnpm 12.4.0',
          '    add pnpm 12.4.0 to /repo/.tool-versions',
        ].join('\n'),
      );
    });

    it('repairs an npm-global pnpm with a global install, reshimming under an asdf node', async () => {
      const provider: PnpmProvider = { kind: 'npm-global', nodeVersion: '24.20.0', path: SHIM_PATH };

      expect((await runPnpm({ provider, result: { version: '9.0.0' } })).stdout).toContain(
        [
          '  pnpm on PATH: /Users/me/.asdf/shims/pnpm, npm-global pnpm under nodejs 24.20.0',
          '  to run the pinned version:',
          '    npm install --global pnpm@12.4.0',
          '    asdf reshim nodejs',
        ].join('\n'),
      );
    });

    it('omits the nodejs version and the reshim under a node outside asdf', async () => {
      const provider: PnpmProvider = { kind: 'corepack', nodeVersion: undefined, path: '/opt/homebrew/bin/pnpm' };
      const absent: PnpmProvider = { kind: 'absent' };
      const execPath = '/opt/homebrew/bin/node';

      expect((await runPnpm({ execPath, provider, result: { version: '9.0.0' } })).stdout).toContain(
        '  pnpm on PATH: /opt/homebrew/bin/pnpm, corepack\n',
      );
      expect((await runPnpm({ execPath, provider: absent })).stdout).toBe(
        [
          `pnpm is not on PATH; ${PIN_LABEL} cannot run`,
          '  pnpm on PATH: none',
          '  to run the pinned version:',
          '    npm install --global pnpm@12.4.0',
          '',
        ].join('\n'),
      );
    });

    it('reports a stranded shim under the running node, pointing at asdf-shims', async () => {
      const provider: PnpmProvider = { kind: 'stranded-shim', path: SHIM_PATH, providingVersions: ['24.18.1'] };

      expect((await runPnpm({ provider, result: { failure: 'exit 126' } })).stdout).toBe(
        [
          `pnpm reported no version (exit 126); ${PIN_LABEL} did not run`,
          '  pnpm on PATH: /Users/me/.asdf/shims/pnpm, asdf shim stranded under nodejs 24.20.0, provided by nodejs 24.18.1; see thor-node asdf-shims',
          '  to run the pinned version:',
          '    npm install --global pnpm@12.4.0',
          '    asdf reshim nodejs',
          '',
        ].join('\n'),
      );
    });

    it('describes a nodejs shim found under a node outside asdf', async () => {
      const provider: PnpmProvider = { kind: 'stranded-shim', path: SHIM_PATH, providingVersions: ['24.18.1'] };

      expect((await runPnpm({ execPath: '/opt/homebrew/bin/node', provider })).stdout).toContain(
        ', asdf shim provided by nodejs 24.18.1, while node at /opt/homebrew/bin/node is not an asdf install\n',
      );
    });

    it('names a provider known only by path and tells the reader to install the pin there', async () => {
      const provider: PnpmProvider = { kind: 'path', path: '/opt/homebrew/bin/pnpm' };

      expect((await runPnpm({ provider, result: { version: '9.0.0' } })).stdout).toBe(
        [
          `pnpm 9.0.0 does not match ${PIN_LABEL}`,
          '  pnpm on PATH: /opt/homebrew/bin/pnpm',
          '  to run the pinned version:',
          '    install pnpm@12.4.0 where pnpm comes from: /opt/homebrew/bin/pnpm',
          '',
        ].join('\n'),
      );
    });

    it('does not run pnpm when it is absent, and exits 1', async () => {
      let ran = false;
      const effects: ThorNodeEffects = {
        ...buildPnpmEffects({ provider: { kind: 'absent' } }),
        runPnpmVersion: () => {
          ran = true;
          return { version: '12.4.0' };
        },
      };

      expect((await runWithBuffers(['pnpm'], effects)).exitCode).toBe(1);
      expect(ran).toBe(false);
    });

    it('exits 3 with the provider alone when no pin is in reach', async () => {
      await expect(runPnpm({ pin: undefined })).resolves.toStrictEqual({
        exitCode: 3,
        stderr: 'No package.json declaring packageManager at or above /repo/packages/lib; nothing to check.\n',
        stdout: 'pnpm on PATH: /Users/me/.asdf/shims/pnpm, corepack under nodejs 24.20.0\n',
      });
    });

    it.each([
      ['yarn@4.0.0', 'packageManager in /repo/package.json is yarn, not pnpm; nothing to check.'],
      ['pnpm', 'packageManager pnpm in /repo/package.json is not <name>@<version>; nothing to check.'],
    ])('exits 3 when the pin does not name a pnpm version: %s', async (spec, reason) => {
      await expect(runPnpm({ pin: { ...PIN, spec } })).resolves.toMatchObject({ exitCode: 3, stderr: `${reason}\n` });
    });

    it('looks the pin up from the working directory and runs pnpm in the pinned directory', async () => {
      const received: string[] = [];
      const effects: ThorNodeEffects = {
        ...buildPnpmEffects({}),
        findPin: (startDir) => {
          received.push(startDir);
          return PIN;
        },
        runPnpmVersion: (dir) => {
          received.push(dir);
          return { version: '12.4.0' };
        },
      };

      await runWithBuffers(['pnpm'], effects);

      expect(received).toStrictEqual(['/repo/packages/lib', '/repo']);
    });

    describe('under --json', () => {
      const corepackProvider = { kind: 'corepack', nodeVersion: '24.20.0', path: SHIM_PATH };
      const pin = { dir: '/repo', manifestPath: '/repo/package.json', version: '12.4.0' };

      it('writes a match without repairs and exits 0', async () => {
        const { exitCode, stderr, stdout } = await runPnpmJson({});

        expect({ exitCode, stderr }).toStrictEqual({ exitCode: 0, stderr: '' });
        expect(JSON.parse(stdout)).toStrictEqual({
          failure: null,
          outcome: 'match',
          pin,
          provider: corepackProvider,
          reason: null,
          repairs: [],
          version: '12.4.0',
        });
      });

      it('writes a mismatch with its repairs and exits 1', async () => {
        const { exitCode, stdout } = await runPnpmJson({ result: { version: '11.24.0' } });

        expect(exitCode).toBe(1);
        expect(JSON.parse(stdout)).toMatchObject({
          outcome: 'mismatch',
          repairs: ['corepack install'],
          version: '11.24.0',
        });
      });

      it('writes an absent pnpm and exits 1', async () => {
        const { exitCode, stdout } = await runPnpmJson({ provider: { kind: 'absent' } });

        expect(exitCode).toBe(1);
        expect(JSON.parse(stdout)).toMatchObject({
          outcome: 'absent',
          provider: { kind: 'absent' },
          repairs: ['npm install --global pnpm@12.4.0', 'asdf reshim nodejs'],
          version: null,
        });
      });

      it('writes the failure when pnpm reports no version, and exits 1', async () => {
        const { exitCode, stdout } = await runPnpmJson({ result: { failure: 'exit 1: boom' } });

        expect(exitCode).toBe(1);
        expect(JSON.parse(stdout)).toMatchObject({ failure: 'exit 1: boom', outcome: 'no-version', version: null });
      });

      it('writes absent optional provider fields as null', async () => {
        const { stdout } = await runPnpmJson({ provider: { ...PLUGIN_PROVIDER, toolVersions: undefined } });

        expect(JSON.parse(stdout)).toMatchObject({
          provider: { kind: 'asdf-plugin', path: SHIM_PATH, toolVersions: null, versions: ['9.0.0'] },
        });
      });

      it('writes a document with the reason, keeps the reason on stderr, and exits 3 when no pin is in reach', async () => {
        const reason = 'No package.json declaring packageManager at or above /repo/packages/lib; nothing to check.';
        const { exitCode, stderr, stdout } = await runPnpmJson({ pin: undefined });

        expect({ exitCode, stderr }).toStrictEqual({ exitCode: 3, stderr: `${reason}\n` });
        expect(JSON.parse(stdout)).toStrictEqual({
          failure: null,
          outcome: 'not-applicable',
          pin: null,
          provider: corepackProvider,
          reason,
          repairs: [],
          version: null,
        });
      });
    });

    it('rejects a positional and an unknown option with exit 2', async () => {
      expect((await runWithBuffers(['pnpm', 'extra'], buildPnpmEffects({}))).exitCode).toBe(2);
      await expect(runWithBuffers(['pnpm', '--all'], buildPnpmEffects({}))).resolves.toMatchObject({
        exitCode: 2,
        stderr: expect.stringContaining("Try 'thor-node pnpm --help'."),
      });
    });
  });
});

// region | Helpers

/** Builds effects for `pnpm` that report the pin, the provider, and the run given, defaulting to a corepack match. */
function buildPnpmEffects(options: PnpmScenario): ThorNodeEffects {
  const pin = 'pin' in options ? options.pin : PIN;

  return {
    ...buildAsdfEffects(),
    execPath: options.execPath ?? EXEC_PATH,
    findPin: () => pin,
    resolvePnpmProvider: () => options.provider ?? COREPACK_PROVIDER,
    runPnpmVersion: () => options.result ?? { version: '12.4.0' },
  };
}

interface PnpmScenario {
  readonly execPath?: string;
  readonly pin?: PackageManagerPin | undefined;
  readonly provider?: PnpmProvider;
  readonly result?: PnpmVersionResult;
}

/** Runs `pnpm` under the scenario's effects. */
function runPnpm(options: PnpmScenario) {
  return runWithBuffers(['pnpm'], buildPnpmEffects(options));
}

/** Runs `pnpm --json` under the scenario's effects. */
function runPnpmJson(options: PnpmScenario) {
  return runWithBuffers(['pnpm', '--json'], buildPnpmEffects(options));
}

// endregion | Helpers
