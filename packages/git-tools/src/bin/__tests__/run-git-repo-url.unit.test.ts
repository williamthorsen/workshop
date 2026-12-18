import { describe, expect, it } from 'vitest';

import type { CommitResult, RemoteUrlResult, WorkTreeState } from '../read-remote-url.ts';
import { type GitRepoUrlEffects, runGitRepoUrl } from '../run-git-repo-url.ts';

const VERSION = '9.9.9';

const COMMITS: Readonly<Record<string, string>> = {
  'HEAD~1': '1111111111111111111111111111111111111111',
  main: '2222222222222222222222222222222222222222',
};

const REMOTES: Readonly<Record<string, string>> = {
  bitbucket: 'git@bitbucket.org:workspace/repo.git',
  gitlab: 'git@gitlab.com:owner/repo.git',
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
    expect(stdout).toMatch(/--branch <name>/);
    expect(stdout).toMatch(/--commit <ref>/);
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

  describe('--branch', () => {
    it('prints the branch URL for a GitHub remote, keeping each slash of the name', async () => {
      await expect(runGitRepoUrl(['--branch', 'feature/foo'], buildEffects())).resolves.toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: 'https://github.com/owner/repo/tree/feature/foo\n',
      });
    });

    it('prints the branch URL for a Bitbucket remote that --remote names', async () => {
      const { exitCode, stdout } = await runGitRepoUrl(
        ['--remote', 'bitbucket', '--branch', 'fix/a/b'],
        buildEffects(),
      );

      expect(exitCode).toBe(0);
      expect(stdout).toBe('https://bitbucket.org/workspace/repo/branch/fix/a/b\n');
    });

    it('encodes a character that a URL path cannot hold as written', async () => {
      const { stdout } = await runGitRepoUrl(['--branch', 'fix/#12'], buildEffects());

      expect(stdout).toBe('https://github.com/owner/repo/tree/fix/%2312\n');
    });

    it('exits 1, naming the host, for a remote that is neither on GitHub nor on Bitbucket', async () => {
      await expect(runGitRepoUrl(['--remote', 'gitlab', '--branch', 'main'], buildEffects())).resolves.toStrictEqual({
        exitCode: 1,
        stderr:
          'git-repo-url: --branch supports GitHub and Bitbucket remotes; the host of remote `gitlab` is gitlab.com.\n',
        stdout: '',
      });
    });

    it('rejects --branch with --commit as a usage error, without reading the remote', async () => {
      const effects: GitRepoUrlEffects = {
        ...buildEffects(),
        checkWorkTree: () => {
          throw new Error('The work tree was checked for conflicting flags.');
        },
      };

      const { exitCode, stderr, stdout } = await runGitRepoUrl(['--branch', 'main', '--commit', 'main'], effects);

      expect(exitCode).toBe(2);
      expect(stderr).toMatch(/--branch and --commit/);
      expect(stdout).toBe('');
    });

    it('rejects a blank name as a usage error', async () => {
      const { exitCode, stderr, stdout } = await runGitRepoUrl(['--branch', ' '], buildEffects());

      expect(exitCode).toBe(2);
      expect(stderr).toMatch(/blank/);
      expect(stdout).toBe('');
    });
  });

  describe('--commit', () => {
    it('prints the commit URL for a GitHub remote', async () => {
      await expect(runGitRepoUrl(['--commit', 'main'], buildEffects())).resolves.toStrictEqual({
        exitCode: 0,
        stderr: '',
        stdout: `https://github.com/owner/repo/commit/${COMMITS['main']}\n`,
      });
    });

    it('prints the commit URL for a Bitbucket remote that --remote names', async () => {
      const { exitCode, stdout } = await runGitRepoUrl(['--remote', 'bitbucket', '--commit', 'HEAD~1'], buildEffects());

      expect(exitCode).toBe(0);
      expect(stdout).toBe(`https://bitbucket.org/workspace/repo/commits/${COMMITS['HEAD~1']}\n`);
    });

    it('exits 1, naming the reference, when it does not resolve to a commit', async () => {
      await expect(runGitRepoUrl(['--commit', 'absent'], buildEffects())).resolves.toStrictEqual({
        exitCode: 1,
        stderr: 'git-repo-url: `absent` does not resolve to a commit.\n',
        stdout: '',
      });
    });

    it('exits 1, naming the host, for a remote that is neither on GitHub nor on Bitbucket', async () => {
      const effects: GitRepoUrlEffects = {
        ...buildEffects(),
        resolveCommit: () => {
          throw new Error('The reference was resolved for an unsupported host.');
        },
      };

      await expect(runGitRepoUrl(['--remote', 'gitlab', '--commit', 'main'], effects)).resolves.toStrictEqual({
        exitCode: 1,
        stderr:
          'git-repo-url: --commit supports GitHub and Bitbucket remotes; the host of remote `gitlab` is gitlab.com.\n',
        stdout: '',
      });
    });

    it('rejects a blank reference as a usage error', async () => {
      const { exitCode, stderr, stdout } = await runGitRepoUrl(['--commit', ' '], buildEffects());

      expect(exitCode).toBe(2);
      expect(stderr).toMatch(/blank/);
      expect(stdout).toBe('');
    });

    it('exits 127 when git is not on PATH at the reference resolution', async () => {
      const effects: GitRepoUrlEffects = {
        ...buildEffects(),
        resolveCommit: () => ({ ok: false, reason: 'git-missing', message: 'spawnSync git ENOENT' }),
      };

      await expect(runGitRepoUrl(['--commit', 'main'], effects)).resolves.toMatchObject({ exitCode: 127 });
    });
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
    resolveCommit: lookUpCommit,
    resolveVersion: () => VERSION,
  };
}

/** Returns the fixed SHA of a reference, or `unresolved` for one that does not name a commit. */
function lookUpCommit(ref: string): CommitResult {
  const sha = COMMITS[ref];
  if (sha === undefined) return { ok: false, reason: 'unresolved' };

  return { ok: true, sha };
}

/** Returns the fixed URL of a remote, or git's message for one that does not exist. */
function lookUpRemote(remote: string): RemoteUrlResult {
  const url = REMOTES[remote];
  if (url === undefined) return { ok: false, reason: 'failed', message: `error: No such remote '${remote}'` };

  return { ok: true, url };
}

// endregion | Helpers
