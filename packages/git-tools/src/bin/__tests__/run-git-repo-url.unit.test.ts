import { describe, expect, it } from 'vitest';

import type { RemoteUrlResult, WorkTreeState } from '../read-remote-url.ts';
import { type GitRepoUrlEffects, runGitRepoUrl } from '../run-git-repo-url.ts';

const VERSION = '9.9.9';

const REMOTES: Readonly<Record<string, string>> = {
  local: '/srv/git/repo.git',
  origin: 'git@github.com:owner/repo.git',
  upstream: 'https://github.com/upstream/repo.git',
};

describe(runGitRepoUrl, () => {
  it('prints the browsable URL of origin by default', async () => {
    await expect(runGitRepoUrl([], buildEffects())).resolves.toStrictEqual({
      exitCode: 0,
      stderr: '',
      stdout: 'https://github.com/owner/repo\n',
    });
  });

  it('reads the remote that --remote names', async () => {
    const { exitCode, stdout } = await runGitRepoUrl(['--remote', 'upstream'], buildEffects());

    expect(exitCode).toBe(0);
    expect(stdout).toBe('https://github.com/upstream/repo\n');
  });

  it('prints the help, which states the exit codes, under --help', async () => {
    const { exitCode, stdout } = await runGitRepoUrl(['--help'], buildEffects());

    expect(exitCode).toBe(0);
    expect(stdout).toMatch(/--remote <name>/);
    expect(stdout).toMatch(/git repo-url/);
    expect(stdout).toMatch(/127 {2}git is not on PATH/);
  });

  it('prints the version under --version', async () => {
    await expect(runGitRepoUrl(['--version'], buildEffects())).resolves.toMatchObject({
      exitCode: 0,
      stdout: '9.9.9\n',
    });
  });

  it('rejects a blank --remote as a usage error', async () => {
    const { exitCode, stderr, stdout } = await runGitRepoUrl(['--remote', ' '], buildEffects());

    expect(exitCode).toBe(2);
    expect(stderr).toMatch(/blank/);
    expect(stdout).toBe('');
  });

  it('exits 1 outside a git work tree without reading the remote', async () => {
    const effects = buildEffects({ workTree: 'outside' });

    await expect(runGitRepoUrl([], effects)).resolves.toStrictEqual({
      exitCode: 1,
      stderr: 'git-repo-url: Not inside a git work tree.\n',
      stdout: '',
    });
  });

  it("reports git's message unchanged for an unknown remote", async () => {
    await expect(runGitRepoUrl(['--remote', 'absent'], buildEffects())).resolves.toStrictEqual({
      exitCode: 1,
      stderr: "error: No such remote 'absent'\n",
      stdout: '',
    });
  });

  it('names the URL and suggests --remote for a remote that is not a network URL', async () => {
    const { exitCode, stderr, stdout } = await runGitRepoUrl(['--remote', 'local'], buildEffects());

    expect(exitCode).toBe(1);
    expect(stderr).toMatch(/\/srv\/git\/repo\.git/);
    expect(stderr).toMatch(/--remote/);
    expect(stdout).toBe('');
  });

  it('exits 127 when git is not on PATH at the work-tree check', async () => {
    await expect(runGitRepoUrl([], buildEffects({ workTree: 'git-missing' }))).resolves.toStrictEqual({
      exitCode: 127,
      stderr: 'git-repo-url: git is not on PATH.\n',
      stdout: '',
    });
  });

  it('exits 127 when git is not on PATH at the remote read', async () => {
    const effects: GitRepoUrlEffects = {
      ...buildEffects(),
      readRemoteUrl: () => ({ ok: false, reason: 'git-missing', message: 'spawnSync git ENOENT' }),
    };

    await expect(runGitRepoUrl([], effects)).resolves.toMatchObject({ exitCode: 127 });
  });
});

// region | Helpers

/** Builds effects over the fixed remotes, inside a work tree unless `workTree` says otherwise. */
function buildEffects({ workTree = 'inside' }: { workTree?: WorkTreeState } = {}): GitRepoUrlEffects {
  return {
    checkWorkTree: () => workTree,
    readRemoteUrl: (remote) => {
      if (workTree !== 'inside') throw new Error('The remote was read outside a work tree.');

      return lookUpRemote(remote);
    },
    resolveVersion: () => VERSION,
  };
}

/** Returns the fixed URL of a remote, or git's message for one that does not exist. */
function lookUpRemote(remote: string): RemoteUrlResult {
  const url = REMOTES[remote];
  if (url === undefined) return { ok: false, reason: 'failed', message: `error: No such remote '${remote}'` };

  return { ok: true, url };
}

// endregion | Helpers
