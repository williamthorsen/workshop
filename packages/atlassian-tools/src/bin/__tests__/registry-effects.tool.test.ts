import fs from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { listRegisteredRepos } from '../registry-effects.ts';

describe(listRegisteredRepos, () => {
  it('returns the name and path of each entry that has both, with the path as written', () => {
    const output = JSON.stringify({
      repos: [
        { name: 'workshop', path: '~/repos/oss/workshop', repo: 'owner/workshop' },
        { name: 'remote-only', repo: 'owner/remote-only' },
        { name: 'toolbelt', path: '/abs/toolbelt' },
      ],
    });
    using tree = createTempTree({}, { prefix: 'atlassian-tools-' });
    writeFakeThorRepo(tree.resolve('bin'), `printf '%s' '${output}'`);

    expect(listRegisteredRepos({ PATH: tree.resolve('bin') })).toStrictEqual({
      repos: [
        { name: 'workshop', path: '~/repos/oss/workshop' },
        { name: 'toolbelt', path: '/abs/toolbelt' },
      ],
    });
  });

  it('asks for the repos as JSON, without widening the listing beyond this machine', () => {
    using tree = createTempTree({}, { prefix: 'atlassian-tools-' });
    writeFakeThorRepo(tree.resolve('bin'), `printf '{"repos":[{"name":"%s","path":"/p"}]}' "$*"`);

    expect(listRegisteredRepos({ PATH: tree.resolve('bin') })).toStrictEqual({
      repos: [{ name: 'list --json', path: '/p' }],
    });
  });

  it('reports a non-zero exit with the first line of stderr', () => {
    using tree = createTempTree({}, { prefix: 'atlassian-tools-' });
    writeFakeThorRepo(tree.resolve('bin'), "echo 'registry not found' >&2\necho 'more' >&2\nexit 3");

    expect(listRegisteredRepos({ PATH: tree.resolve('bin') })).toStrictEqual({
      failure: 'thor-repo list exited 3: registry not found',
    });
  });

  it.each([
    ['not JSON', 'echo nope', 'thor-repo list printed output that is not JSON'],
    ['JSON without repos', "echo '{}'", 'thor-repo list printed JSON without a `repos` array'],
  ])('reports output that is %s', (_label, body, failure) => {
    using tree = createTempTree({}, { prefix: 'atlassian-tools-' });
    writeFakeThorRepo(tree.resolve('bin'), body);

    expect(listRegisteredRepos({ PATH: tree.resolve('bin') })).toStrictEqual({ failure });
  });

  it('reports a thor-repo that is not on PATH', () => {
    using tree = createTempTree({ 'empty/.keep': '' }, { prefix: 'atlassian-tools-' });

    expect(listRegisteredRepos({ PATH: tree.resolve('empty') })).toStrictEqual({
      failure: 'thor-repo is not on PATH',
    });
  });
});

// region | Helpers

/** Writes an executable `thor-repo` shell script with the given body into a directory. */
function writeFakeThorRepo(dir: string, body: string): void {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(`${dir}/thor-repo`, `#!/bin/sh\n${body}\n`, { mode: 0o755 });
}

// endregion | Helpers
