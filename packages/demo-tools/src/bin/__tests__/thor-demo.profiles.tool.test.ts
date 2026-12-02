import { existsSync, symlinkSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { resolveCloneDir, resolveSeedDir } from '../../profiles/profile-paths.ts';
import { createDemoRepo, type DemoRepo } from '../test-utils/create-demo-repo.ts';
import { runThorDemo } from '../test-utils/run-thor-demo.ts';

describe('thor-demo recording profiles', () => {
  it("records each demo on its own clone of the seed's sign-ins", () => {
    using repo = createRepoWithTwoDemos();
    repo.tree.write(seedPath(repo, 'Default/Cookies'), 'signed in');

    runThorDemo(['probe', 'quickstart'], repo.tree.dir);
    const { stderr } = runThorDemo(['render', 'tour'], repo.tree.dir);

    const profiles = repo.readCalls().map((call) => call.env['AIDEMO_CHROME_PROFILE']);
    expect(profiles).toStrictEqual([resolveClone(repo, 'quickstart'), resolveClone(repo, 'tour')]);
    expect(repo.tree.read(clonePath(repo, 'quickstart', 'Default/Cookies'))).toBe('signed in');
    expect(repo.tree.read(clonePath(repo, 'tour', 'Default/Cookies'))).toBe('signed in');
    expect(stderr).toContain(`copied the seed profile ${resolveSeed(repo)} into ${resolveClone(repo, 'tour')}`);
  });

  it('copies the seed again after a login', () => {
    using repo = createRepoWithTwoDemos();
    repo.tree.write(seedPath(repo, 'Default/Cookies'), 'first sign-in');
    runThorDemo(['probe', 'quickstart'], repo.tree.dir);

    runThorDemo(['login', '--no-wait'], repo.tree.dir);
    repo.tree.write(seedPath(repo, 'Default/Cookies'), 'second sign-in');
    runThorDemo(['probe', 'quickstart'], repo.tree.dir);

    expect(repo.tree.read(clonePath(repo, 'quickstart', 'Default/Cookies'))).toBe('second sign-in');
  });

  it('does not create a clone under --fresh or with a declared profile', () => {
    using fresh = createRepoWithTwoDemos();
    using declared = createRepoWithTwoDemos({ config: 'aidemo:\n  env:\n    AIDEMO_CHROME_PROFILE: /declared\n' });

    runThorDemo(['probe', 'quickstart', '--fresh'], fresh.tree.dir);
    runThorDemo(['probe', 'quickstart'], declared.tree.dir);

    expect(existsSync(resolveClone(fresh, 'quickstart'))).toBe(false);
    expect(existsSync(resolveClone(declared, 'quickstart'))).toBe(false);
    expect(declared.readCalls()[0]?.env['AIDEMO_CHROME_PROFILE']).toBe('/declared');
  });

  it('exits 1 without starting aidemo while a Chrome holds the seed open', () => {
    using repo = createRepoWithTwoDemos();
    repo.tree.write(seedPath(repo, 'Local State'), '{}');
    symlinkSync(`host-${process.pid}`, repo.tree.resolve(seedPath(repo, 'SingletonLock')));

    const { status, stderr } = runThorDemo(['probe', 'quickstart'], repo.tree.dir);

    expect(status).toBe(1);
    expect(stderr).toContain(`thor-demo: Chrome is running on ${resolveSeed(repo)} (pid ${process.pid})`);
    expect(repo.readCalls()).toStrictEqual([]);
  });

  it('prints each profile by role, and resets a clone without running aidemo', () => {
    using repo = createRepoWithTwoDemos();
    runThorDemo(['probe', 'tour'], repo.tree.dir);

    const listed = runThorDemo(['profile'], repo.tree.dir);
    const reset = runThorDemo(['profile', 'reset', 'tour'], repo.tree.dir);

    expect(listed).toMatchObject({
      status: 0,
      stdout: `seed: ${resolveSeed(repo)} (exists: no)\nclone tour: ${resolveClone(repo, 'tour')}\n`,
    });
    expect(reset.status).toBe(0);
    expect(existsSync(resolveClone(repo, 'tour'))).toBe(false);
    expect(repo.readCalls()).toHaveLength(1);
  });

  it('exits 1 when a reset finds a profile open', () => {
    using repo = createRepoWithTwoDemos();
    repo.tree.write(seedPath(repo, 'Local State'), '{}');
    symlinkSync(`host-${process.pid}`, repo.tree.resolve(seedPath(repo, 'SingletonLock')));

    const { status, stderr } = runThorDemo(['profile', 'reset'], repo.tree.dir);

    expect(status).toBe(1);
    expect(stderr).toContain(`thor-demo profile: Chrome is running on ${resolveSeed(repo)}`);
  });
});

// region | Helpers

/** Returns the path, relative to the repository, of `file` in the clone of `demo`, under a home at the root. */
function clonePath(repo: DemoRepo, demo: string, file: string): string {
  return path.relative(repo.tree.dir, path.join(resolveClone(repo, demo), file));
}

/** Creates a demo repository with `quickstart` and `tour`. */
function createRepoWithTwoDemos(options: Parameters<typeof createDemoRepo>[0] = {}): DemoRepo {
  const repo = createDemoRepo(options);
  repo.tree.write('demos/tour/generated/storyboard.json', '{}');
  return repo;
}

/** Returns the clone of `demo` for a run whose home is the repository root. */
function resolveClone(repo: DemoRepo, demo: string): string {
  return resolveCloneDir(repo.tree.dir, path.basename(repo.tree.dir), demo);
}

/** Returns the seed for a run whose home is the repository root. */
function resolveSeed(repo: DemoRepo): string {
  return resolveSeedDir(repo.tree.dir, path.basename(repo.tree.dir));
}

/** Returns the path, relative to the repository, of `file` in the seed, under a home at the root. */
function seedPath(repo: DemoRepo, file: string): string {
  return path.relative(repo.tree.dir, path.join(resolveSeed(repo), file));
}

// endregion | Helpers
