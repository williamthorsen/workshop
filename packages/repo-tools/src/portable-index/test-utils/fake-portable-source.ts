import fs from 'node:fs';
import path from 'node:path';

import type { PortableSource, RepositoryHead } from '../github-source.ts';

/**
 * Builds a source that serves each repository's head and file tree from memory, counting the trees that it extracts.
 * A repository given as a string fails with that reason; one left out is reported as not found.
 */
export function buildFakePortableSource(
  repositories: Record<string, FakeRepository | string>,
): PortableSource & { extracted: string[] } {
  const extracted: string[] = [];
  return {
    extracted,
    extractTree: (repo, commit, dir) => {
      const fake = repositories[repo];
      if (typeof fake !== 'object' || fake.commit !== commit) return `no tarball for ${repo} at ${commit}`;
      extracted.push(repo);
      for (const [relativePath, content] of Object.entries(fake.files)) {
        const target = path.join(dir, relativePath);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content);
      }
      return;
    },
    readHeads: (repos) =>
      Object.fromEntries(
        repos.map((repo): [string, RepositoryHead | string] => {
          const fake = repositories[repo];
          if (fake === undefined) return [repo, 'not found on GitHub'];
          if (typeof fake === 'string') return [repo, fake];
          return [repo, { commit: fake.commit, defaultBranch: 'main', visibility: fake.visibility ?? 'public' }];
        }),
      ),
  };
}

/** One repository that a fake source serves. */
export interface FakeRepository {
  commit: string;
  files: Record<string, string>;
  visibility?: string;
}
