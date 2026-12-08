import { describe, expect, it } from 'vitest';

import { buildClone, FAKE_HOME } from '../test-utils/fake-clones.ts';
import { ABSOLUTE_REGISTRY, CURRENT_CLONES, CURRENT_GITHUB, facts, REGISTRY } from '../test-utils/registry-fixtures.ts';
import { buildRegistryRunner } from '../test-utils/registry-runner.ts';
import { runCaptured } from '../test-utils/run-captured.ts';

const run = buildRegistryRunner({ clones: CURRENT_CLONES, github: CURRENT_GITHUB, registry: REGISTRY });

describe('add', () => {
  it('writes the absolute path of a clone without HOME', async () => {
    const { registryText, result } = await run(['add', `${FAKE_HOME}/repos/delta`, '--write'], {
      clones: { delta: buildClone({}) },
      env: {},
      github: { 'owner/delta': facts('private') },
      origins: { delta: 'git@github.com:owner/delta.git' },
      registry: ABSOLUTE_REGISTRY,
    });
    expect(result.status).toBe(0);
    expect(registryText).toContain(`  - name: delta\n    path: ${FAKE_HOME}/repos/delta\n`);
  });

  it('refuses a ~ target without HOME, writing nothing', async () => {
    const { registryText, result } = await run(['add', '~/repos/delta', '--write'], {
      clones: { delta: buildClone({}) },
      env: {},
      registry: ABSOLUTE_REGISTRY,
    });
    expect(result.stderr).toBe('thor-repo: cannot expand ~/repos/delta: HOME is unset or empty');
    expect(result.status).toBe(1);
    expect(registryText).toBe(ABSOLUTE_REGISTRY);
  });

  it('prints the entry for a clone that the registry lacks, without writing it', async () => {
    const clones = { delta: buildClone({ 'package.json': { vue: '3' } }) };
    const { registryText, result } = await run(['add', '~/repos/delta'], {
      clones,
      origins: { delta: 'git@github.com:owner/delta.git' },
    });
    expect(result.stdout).toBe('  - name: delta\n    path: ~/repos/delta\n    repo: owner/delta\n    stack: [vue]');
    expect(result.stderr).toContain(
      'thor-repo: owner/delta: cannot read GitHub: no such repo; the entry omits visibility and runner',
    );
    expect(result.stderr).toContain('thor-repo: nothing written; pass --write');
    expect(registryText).toBe(REGISTRY);
    expect(result.status).toBe(0);
  });

  it('appends the entry under --write with its GitHub fields, reading an HTTPS origin', async () => {
    const clones = { delta: buildClone({}) };
    const origins = { delta: 'https://github.com/owner/delta' };
    const github = { 'owner/delta': facts('private', 'imac2') };
    const { registryText, result } = await run(['add', `${FAKE_HOME}/repos/delta`, '--write'], {
      clones,
      github,
      origins,
    });
    expect(result.status).toBe(0);
    expect(registryText).toBe(
      `${REGISTRY}  - name: delta\n    path: ~/repos/delta\n    repo: owner/delta\n    visibility: private\n    runner: imac2\n`,
    );
  });

  it('omits runner when CI_RUNS_ON is unsupported', async () => {
    const github = {
      'owner/delta': { runner: undefined, runnerProblem: 'is empty', visibility: 'public' as const },
    };
    const { result } = await run(['add', '~/repos/delta'], {
      clones: { delta: buildClone({}) },
      github,
      origins: { delta: 'git@github.com:owner/delta.git' },
    });
    expect(result.stdout).toBe(
      '  - name: delta\n    path: ~/repos/delta\n    repo: owner/delta\n    visibility: public',
    );
    expect(result.stderr).toContain('thor-repo: owner/delta: CI_RUNS_ON is empty; the entry omits runner');
  });

  it('omits the GitHub fields for an origin hosted elsewhere, appending the entry under --write', async () => {
    // The reader knows the path, so a GitHub read would add `visibility` to the entry.
    const github = { 'ws/wthorsen-demos': facts('private') };
    const { registryText, result } = await run(['add', '~/repos/demos', '--write'], {
      clones: { demos: buildClone({}) },
      github,
      origins: { demos: 'https://u@bitbucket.org/ws/wthorsen-demos.git' },
    });
    expect(result.stdout).toBe('  - name: wthorsen-demos\n    path: ~/repos/demos');
    expect(result.stderr).toContain(
      `thor-repo: ${FAKE_HOME}/repos/demos: origin host bitbucket.org is not github.com; the entry omits repo, visibility, and runner`,
    );
    expect(result.stderr).not.toContain('GitHub');
    expect(registryText).toBe(`${REGISTRY}  - name: wthorsen-demos\n    path: ~/repos/demos\n`);
    expect(result.status).toBe(0);
  });

  it('does not match a new clone hosted elsewhere to an entry that also lacks repo', async () => {
    const registry = `${REGISTRY}  - name: epsilon\n    path: ~/repos/epsilon\n`;
    const { result } = await run(['add', '~/repos/demos'], {
      clones: { demos: buildClone({}) },
      origins: { demos: 'git@bitbucket.org:ws/demos.git' },
      registry,
    });
    expect(result.stdout).toBe('  - name: demos\n    path: ~/repos/demos');
    expect(result.status).toBe(0);
  });

  it('refuses a clone hosted elsewhere that is registered without repo, matching its path', async () => {
    const registry = `${REGISTRY}  - name: demos\n    path: ~/repos/demos\n`;
    const { result } = await run(['add', '~/repos/demos'], {
      clones: { demos: buildClone({}) },
      origins: { demos: 'git@bitbucket.org:ws/wthorsen-demos.git' },
      registry,
    });
    expect(result.stderr).toContain('already registered as demos');
    expect(result.status).toBe(1);
  });

  it('reports why the tracked files of a clone cannot be listed', async () => {
    const { registryText, result } = await run(['add', '~/repos/delta', '--write'], {
      clones: { delta: { files: {}, tracked: 'git ls-files was killed by SIGKILL' } },
      origins: { delta: 'git@github.com:owner/delta.git' },
    });
    expect(result.stderr).toBe(
      `thor-repo: cannot list the tracked files of ${FAKE_HOME}/repos/delta: git ls-files was killed by SIGKILL`,
    );
    expect(registryText).toBe(REGISTRY);
    expect(result.status).toBe(1);
  });

  it.each([
    [
      'a registered clone',
      ['add', '~/repos/alpha'],
      { alpha: 'git@github.com:owner/alpha.git' },
      'already registered as alpha',
    ],
    ['a path outside any clone', ['add', '~/elsewhere'], {}, 'is not in a git clone'],
    ['a clone without an origin remote', ['add', '~/repos/delta'], {}, 'has no origin remote'],
  ])('refuses %s', async (_, args, origins, message) => {
    const clones = { alpha: CURRENT_CLONES.alpha, delta: buildClone({}) };
    const { result } = await run(args, { clones, origins });
    expect(result.stderr).toContain(message);
    expect(result.status).toBe(1);
  });
});

describe('add --local', () => {
  const setup = {
    clones: { ...CURRENT_CLONES, delta: buildClone({}) },
    github: { 'owner/delta': facts('private') },
    origins: { delta: 'git@github.com:owner/delta.git' },
  };
  const DELTA = '  - name: delta\n    path: ~/repos/delta\n    repo: owner/delta\n    visibility: private\n';

  it('creates the local tier with the entry under --write, leaving the base untouched', async () => {
    const { localRegistryText, registryText, result } = await run(
      ['add', '~/repos/delta', '--write', '--local'],
      setup,
    );
    expect(result.status).toBe(0);
    expect(result.stderr).toMatch(/^thor-repo: appended delta to .*repos\.local\.yaml$/);
    expect(localRegistryText).toBe(`repos:\n${DELTA}`);
    expect(registryText).toBe(REGISTRY);
  });

  it('appends to an existing local tier', async () => {
    const local = 'repos:\n  - name: alpha\n    path: /mnt/alpha\n';
    const { localRegistryText } = await run(['add', '~/repos/delta', '--write', '--local'], {
      ...setup,
      localRegistry: local,
    });
    expect(localRegistryText).toBe(`${local}${DELTA}`);
  });

  it('refuses a clone that the local tier already registers', async () => {
    const local = `repos:\n${DELTA}`;
    const { result } = await run(['add', '~/repos/delta', '--write'], { ...setup, localRegistry: local });
    expect(result.stderr).toBe(`thor-repo: ${FAKE_HOME}/repos/delta is already registered as delta`);
    expect(result.status).toBe(1);
  });

  it('refuses --write --local to a local tier in a checkout on the live branch, naming --local-file', async () => {
    const { localRegistryText, result } = await run(['add', '~/repos/delta', '--write', '--local'], {
      ...setup,
      branch: 'live',
    });
    expect(result.stderr).toContain('--local-file <branch worktree copy>');
    expect(result.status).toBe(1);
    expect(localRegistryText).toBeUndefined();
  });

  it('refuses --local without HOME or --local-file', async () => {
    const result = await runCaptured(['add', '/repos/delta', '--local', '--file', '/repos.yaml'], { env: {} });
    expect(result.stderr).toBe(
      'thor-repo: cannot find the default local registry ~/.config/repos.local.yaml: HOME is unset or empty; pass --local-file',
    );
    expect(result.status).toBe(1);
  });
});
