import { describe, expect, it } from 'vitest';

import { FAKE_HOME } from '../test-utils/fake-clones.ts';
import { CURRENT_CLONES, PREFIXED_REGISTRY, REGISTRY } from '../test-utils/registry-fixtures.ts';
import { buildRegistryRunner } from '../test-utils/registry-runner.ts';

const run = buildRegistryRunner({ clones: CURRENT_CLONES, registry: REGISTRY });

describe('view', () => {
  it('prints each declared field of the entry, in a fixed order, with its path expanded', async () => {
    const { result } = await run(['view', 'alpha'], { registry: PREFIXED_REGISTRY });
    expect(result.stdout).toBe(
      [
        'name:       alpha',
        `path:       ${FAKE_HOME}/repos/alpha`,
        'repo:       owner/alpha',
        'prefix:     A',
        'visibility: private',
        'runner:     imac2',
        'stack:      nmr',
        'tags:       live',
      ].join('\n'),
    );
    expect(result.status).toBe(0);
  });

  it('omits the fields that the entry does not declare, and joins a list with commas', async () => {
    const { result } = await run(['view', 'beta']);
    expect(result.stdout).toBe(
      [
        'name:       beta',
        `path:       ${FAKE_HOME}/repos/beta`,
        'repo:       owner/beta',
        'visibility: private',
        'tags:       live, vault',
      ].join('\n'),
    );
  });

  it('expands the former paths', async () => {
    const registry = 'repos:\n  - name: moved\n    path: ~/repos/new\n    formerPaths: [~/repos/old, ~/src/older]\n';
    const { result } = await run(['view', 'moved'], { registry });
    expect(result.stdout).toBe(
      [
        'name:        moved',
        `path:        ${FAKE_HOME}/repos/new`,
        `formerPaths: ${FAKE_HOME}/repos/old, ${FAKE_HOME}/src/older`,
      ].join('\n'),
    );
  });

  it('prints the entry merged with the local tier', async () => {
    const localRegistry = 'repos:\n  - name: beta\n    path: ~/mnt/beta\n    tags: [vault]\n';
    const { result } = await run(['view', 'beta'], { localRegistry });
    expect(result.stdout).toBe(
      [
        'name:       beta',
        `path:       ${FAKE_HOME}/mnt/beta`,
        'repo:       owner/beta',
        'visibility: private',
        'tags:       vault',
      ].join('\n'),
    );
  });

  it('prints the merged fields as written under --json', async () => {
    const localRegistry = 'repos:\n  - name: beta\n    path: ~/mnt/beta\n';
    const { result } = await run(['view', 'beta', '--json'], { localRegistry });
    expect(JSON.parse(result.stdout)).toStrictEqual({
      name: 'beta',
      path: '~/mnt/beta',
      repo: 'owner/beta',
      tags: ['live', 'vault'],
      visibility: 'private',
    });
    expect(result.status).toBe(0);
  });

  it('refuses a name that the registry does not contain', async () => {
    const { result } = await run(['view', 'delta']);
    expect(result).toStrictEqual({
      status: 1,
      stderr: 'thor-repo: the registry does not contain an entry named delta',
      stdout: '',
    });
  });

  it('refuses a name that more than one entry of the base declares', async () => {
    const registry = 'repos:\n  - name: twin\n    path: ~/repos/one\n  - name: twin\n    path: ~/repos/two\n';
    const { result } = await run(['view', 'twin'], { registry });
    expect(result).toStrictEqual({
      status: 1,
      stderr: 'thor-repo: the registry contains 2 entries named twin',
      stdout: '',
    });
  });

  it('refuses a ~ path without HOME, and prints it as written under --json', async () => {
    const { result } = await run(['view', 'alpha'], { env: {} });
    expect(result.stderr).toBe('thor-repo: cannot expand ~/repos/alpha: HOME is unset or empty');
    expect(result.status).toBe(1);
    const json = await run(['view', 'alpha', '--json'], { env: {} });
    expect(JSON.parse(json.result.stdout)).toMatchObject({ path: '~/repos/alpha' });
  });
});
