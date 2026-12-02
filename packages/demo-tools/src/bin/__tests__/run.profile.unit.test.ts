import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveCloneDir, resolveCloneRoot, resolveSeedDir } from '../../profiles/profile-paths.ts';
import { run } from '../run.ts';
import { buildRunEffects, STUB_HOME_DIR } from '../test-utils/build-run-effects.ts';
import { createDemoRepo } from '../test-utils/create-demo-repo.ts';
import { selectLaunch, selectProfile } from '../test-utils/select-request.ts';

describe('run login', () => {
  it('launches aidemo login from the repository root on the seed, which it marks changed', async () => {
    using repo = createDemoRepo();
    const args = ['login', '--url', 'https://app.example.com/'];

    const { exitCode, request, stderr } = await run(args, buildRunEffects({ cwd: repo.tree.resolve('demos') }));

    const seedDir = resolveSeedDir(STUB_HOME_DIR, path.basename(repo.tree.dir));
    expect(exitCode).toBe(0);
    expect(stderr).toBe('');
    expect(selectLaunch(request)).toStrictEqual({
      args,
      bin: repo.tree.resolve('node_modules/@tandryukha/aidemo/bin/aidemo.mjs'),
      cwd: repo.tree.dir,
      env: { AIDEMO_CHROME_PROFILE: seedDir },
      profile: { kind: 'seed', markChanged: true, seedDir },
    });
  });

  it('does not mark the seed when aidemo login is passed another profile', async () => {
    using repo = createDemoRepo();

    const { request } = await run(['login', '--profile', '/elsewhere'], buildRunEffects({ cwd: repo.tree.dir }));

    expect(selectLaunch(request)?.profile).toMatchObject({ kind: 'seed', markChanged: false });
  });

  it('forwards the arguments after a literal --, help flags included', async () => {
    using repo = createDemoRepo();

    const { request } = await run(['login', '--', '--help'], buildRunEffects({ cwd: repo.tree.dir }));

    expect(selectLaunch(request)?.args).toStrictEqual(['login', '--help']);
  });

  it('does not check the ignore rules', async () => {
    using repo = createDemoRepo();

    const effects = buildRunEffects({ cwd: repo.tree.dir, findUnignoredPaths: (_dir, paths) => paths });
    const { stderr } = await run(['login'], effects);

    expect(stderr).toBe('');
  });

  it('prints its own help on --help', async () => {
    const { exitCode, request, stdout } = await run(['login', '--help'], buildRunEffects());

    expect(exitCode).toBe(0);
    expect(request).toBeUndefined();
    expect(stdout).toContain('Arguments for aidemo login');
  });

  it('reports a missing configuration with exit 1', async () => {
    const { exitCode, request, stderr } = await run(['login'], buildRunEffects());

    expect(exitCode).toBe(1);
    expect(request).toBeUndefined();
    expect(stderr).toMatch(/^thor-demo login: .config\/thor-demo.yaml not found/);
  });
});

describe('run profile', () => {
  it('acts on the seed and every clone by default, with path as the action', async () => {
    using repo = createDemoRepo();

    const { exitCode, request } = await run(['profile'], buildRunEffects({ cwd: repo.tree.dir }));

    const label = path.basename(repo.tree.dir);
    expect(exitCode).toBe(0);
    expect(selectProfile(request)).toStrictEqual({
      action: 'path',
      target: {
        kind: 'repository',
        cloneRoot: resolveCloneRoot(STUB_HOME_DIR, label),
        seedDir: resolveSeedDir(STUB_HOME_DIR, label),
      },
    });
  });

  it("acts on one demo's clone when a demo is named", async () => {
    using repo = createDemoRepo();

    const { request } = await run(['profile', 'reset', 'demos/quickstart'], buildRunEffects({ cwd: repo.tree.dir }));

    expect(selectProfile(request)).toStrictEqual({
      action: 'reset',
      target: {
        kind: 'demo',
        cloneDir: resolveCloneDir(STUB_HOME_DIR, path.basename(repo.tree.dir), 'quickstart'),
        demo: 'quickstart',
      },
    });
  });

  it('acts on the profile that AIDEMO_CHROME_PROFILE names, demo or not', async () => {
    using repo = createDemoRepo();

    const effects = buildRunEffects({ cwd: repo.tree.dir, env: { AIDEMO_CHROME_PROFILE: '/inherited' } });
    const { request } = await run(['profile', 'reset', 'quickstart'], effects);

    expect(selectProfile(request)?.target).toStrictEqual({ kind: 'override', profileDir: '/inherited' });
  });

  it.each([
    [['profile', 'wipe']],
    [['profile', 'path', 'missing']],
    [['profile', '--profile', '/elsewhere']],
    [['profile', 'path', 'quickstart', 'extra']],
  ])('rejects %j as a usage error', async (args) => {
    using repo = createDemoRepo();

    const { exitCode, request } = await run(args, buildRunEffects({ cwd: repo.tree.dir }));

    expect(exitCode).toBe(2);
    expect(request).toBeUndefined();
  });

  it('reports a missing configuration with exit 1', async () => {
    const { exitCode, request, stderr } = await run(['profile'], buildRunEffects());

    expect(exitCode).toBe(1);
    expect(request).toBeUndefined();
    expect(stderr).toMatch(/^thor-demo profile: .config\/thor-demo.yaml not found/);
  });
});
