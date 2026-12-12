import assert from 'node:assert';

import { parseRegistry, type Registry } from '../registry.ts';

/** Returns the entry of a registry by name, failing the test when it is absent. */
export function entry(registry: Registry, name: string): Registry['entries'][number] {
  const found = registry.entries.find((candidate) => candidate.name === name);
  if (found === undefined) throw new Error(`fixture has no entry ${name}`);
  return found;
}

export const FIXTURE = `# A registry header.
#
# tags:
#   live -- deploys from a live worktree.
repos:
  - name: alpha
    path: ~/repos/alpha
    repo: owner/alpha
    tags: [live, vault]
  # A comment above an entry.
  - name: beta
    path: ~/repos/beta
    repo: owner/beta
    stack: [nextjs, react]
  - name: gamma # trailing comment
    path: ~/repos/gamma
    repo: owner/gamma
    tags: [live]
    stack: [supabase]
`;

export const GITHUB_FIXTURE = `repos:
  - name: alpha
    path: ~/repos/alpha
    repo: owner/alpha
    visibility: public
    tags: [live]
  - name: beta
    path: ~/repos/beta
    repo: owner/beta
    visibility: private
    runner: imac2
    stack: [nmr]
`;

/** Parses registry text, failing the test when it is refused. */
export function parse(text: string): Registry {
  const registry = parseRegistry(text);
  if (typeof registry === 'string') assert.fail(registry);
  return registry;
}
