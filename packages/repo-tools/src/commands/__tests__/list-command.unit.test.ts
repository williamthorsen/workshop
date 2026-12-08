import { describe, expect, it } from 'vitest';

import { buildFakeAdapters, FAKE_HOME } from '../test-utils/fake-clones.ts';
import {
  ABSOLUTE_REGISTRY,
  CURRENT_CLONES,
  CURRENT_GITHUB,
  PREFIXED_REGISTRY,
  REGISTRY,
} from '../test-utils/registry-fixtures.ts';
import { buildRegistryRunner } from '../test-utils/registry-runner.ts';
import { runCaptured } from '../test-utils/run-captured.ts';

const run = buildRegistryRunner({ clones: CURRENT_CLONES, github: CURRENT_GITHUB, registry: REGISTRY });

describe('list', () => {
  it('lists a registry of absolute paths without HOME', async () => {
    const { result } = await run(['list'], { env: {}, registry: ABSOLUTE_REGISTRY });
    expect(result.stdout).toBe(`${FAKE_HOME}/repos/alpha\n${FAKE_HOME}/repos/beta\n${FAKE_HOME}/repos/gamma`);
    expect(result.status).toBe(0);
  });

  it('refuses a ~ path without HOME', async () => {
    const { result } = await run(['list'], { env: {} });
    expect(result.stderr).toBe('thor-repo: cannot expand ~/repos/alpha: HOME is unset or empty');
    expect(result.stdout).toBe('');
    expect(result.status).toBe(1);
  });

  it('refuses the default registry without HOME, pointing to --file', async () => {
    const result = await runCaptured(['list'], { env: {} });
    expect(result.stderr).toBe(
      'thor-repo: cannot find the default registry ~/.config/repos.yaml: HOME is unset or empty; pass --file',
    );
    expect(result.status).toBe(1);
  });

  it('prints every path with ~ expanded', async () => {
    const { result } = await run(['list']);
    expect(result.stdout).toBe(`${FAKE_HOME}/repos/alpha\n${FAKE_HOME}/repos/beta\n${FAKE_HOME}/repos/gamma`);
    expect(result.status).toBe(0);
  });

  it('narrows by tag and by stack, combining the two', async () => {
    expect((await run(['list', '--tag', 'vault'])).result.stdout).toBe(`${FAKE_HOME}/repos/beta`);
    expect((await run(['list', '--stack', 'react'])).result.stdout).toBe(`${FAKE_HOME}/repos/gamma`);
    expect((await run(['list', '--stack', 'nmr', '--tag', 'live'])).result.stdout).toBe(`${FAKE_HOME}/repos/alpha`);
    expect((await run(['list', '--stack', 'react', '--tag', 'live'])).result.stdout).toBe('');
  });

  it('emits the selected entries under a repos key, with paths and stack as written', async () => {
    const { result } = await run(['list', '--tag', 'live', '--json']);
    expect(JSON.parse(result.stdout)).toStrictEqual({
      repos: [
        {
          name: 'alpha',
          path: '~/repos/alpha',
          repo: 'owner/alpha',
          runner: 'imac2',
          stack: ['nmr'],
          tags: ['live'],
          visibility: 'private',
        },
        { name: 'beta', path: '~/repos/beta', repo: 'owner/beta', tags: ['live', 'vault'], visibility: 'private' },
      ],
    });
  });

  it('emits the prefix of an entry that declares one', async () => {
    const { result } = await run(['list', '--json'], { registry: PREFIXED_REGISTRY });
    expect(JSON.parse(result.stdout)).toStrictEqual({
      repos: [
        expect.objectContaining({ name: 'alpha', prefix: 'A' }),
        expect.not.objectContaining({ prefix: expect.anything() }),
        expect.objectContaining({ name: 'gamma', prefix: 'G' }),
      ],
    });
  });

  it('refuses a registry in which two prefixes differ only in case', async () => {
    const registry = PREFIXED_REGISTRY.replace('    repo: owner/beta\n', '    repo: owner/beta\n    prefix: a\n');
    const { result } = await run(['list'], { registry });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("entries 1 (alpha) and 2 (beta) declare the same prefix: 'A' and 'a'");
  });

  it('narrows by visibility and by runner', async () => {
    expect((await run(['list', '--visibility', 'public'])).result.stdout).toBe(`${FAKE_HOME}/repos/gamma`);
    expect((await run(['list', '--runner', 'imac2'])).result.stdout).toBe(`${FAKE_HOME}/repos/alpha`);
    expect((await run(['list', '--visibility', 'public', '--runner', 'imac2'])).result.stdout).toBe('');
  });

  it('rejects a visibility outside public and private', async () => {
    const { result } = await run(['list', '--visibility', 'internal']);
    expect(result.stderr).toContain('internal');
    expect(result.status).toBe(2);
  });

  it('lists only the entries whose clone is present by default, and the others under --clone', async () => {
    const clones = { alpha: CURRENT_CLONES.alpha, gamma: CURRENT_CLONES.gamma };
    expect((await run(['list'], { clones })).result.stdout).toBe(`${FAKE_HOME}/repos/alpha\n${FAKE_HOME}/repos/gamma`);
    expect((await run(['list', '--clone', 'absent'], { clones })).result.stdout).toBe(`${FAKE_HOME}/repos/beta`);
    expect((await run(['list', '--clone', 'all'], { clones })).result.stdout).toBe(
      `${FAKE_HOME}/repos/alpha\n${FAKE_HOME}/repos/beta\n${FAKE_HOME}/repos/gamma`,
    );
    const { result } = await run(['list', '--clone', 'absent', '--json'], { clones });
    expect(JSON.parse(result.stdout)).toMatchObject({ repos: [{ name: 'beta' }] });
  });

  it('rejects a stack name that the detector table does not define', async () => {
    const { result } = await run(['list', '--stack', 'nextj']);
    expect(result.stderr).toContain('nextj');
    expect(result.status).toBe(2);
  });

  it('refuses a selected entry without a path, and passes over one that the selection excludes', async () => {
    const registry = 'repos:\n  - name: pathless\n  - name: tagged\n    path: ~/repos/tagged\n    tags: [live]\n';
    const { result } = await run(['list'], { registry });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('thor-repo: registry entry has no path');
    expect((await run(['list', '--tag', 'live', '--clone', 'all'], { registry })).result.stdout).toBe(
      `${FAKE_HOME}/repos/tagged`,
    );
  });

  it('reads a missing default registry as empty', async () => {
    const result = await runCaptured(['list', '--clone', 'all'], {
      adapters: buildFakeAdapters({}),
      env: { HOME: FAKE_HOME },
    });
    expect(result).toStrictEqual({ status: 0, stderr: '', stdout: '' });
  });

  it.each([['--file'], ['--local-file']])('names a registry that %s names and that it cannot find', async (flag) => {
    const file = `${FAKE_HOME}/missing.yaml`;
    const result = await runCaptured(['list', flag, file], {
      adapters: buildFakeAdapters({}),
      env: { HOME: FAKE_HOME },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toBe(`thor-repo: registry not found: ${file}`);
  });
});

describe('list with a local tier', () => {
  const LOCAL =
    'repos:\n  - name: beta\n    path: ~/mnt/beta\n  - name: delta\n    path: ~/repos/delta\n    tags: [live]\n';

  it('lists the local entries merged over the base', async () => {
    const clones = { ...CURRENT_CLONES, delta: CURRENT_CLONES.beta };
    const { result } = await run(['list', '--tag', 'live', '--clone', 'all'], { clones, localRegistry: LOCAL });
    expect(result.stdout).toBe(
      [`${FAKE_HOME}/repos/alpha`, `${FAKE_HOME}/mnt/beta`, `${FAKE_HOME}/repos/delta`].join('\n'),
    );
    expect(result.status).toBe(0);
  });

  it('emits each merged entry under --json, keeping the base keys that the local entry does not declare', async () => {
    const { result } = await run(['list', '--json', '--clone', 'all'], { localRegistry: LOCAL });
    expect(JSON.parse(result.stdout)).toStrictEqual({
      repos: [
        expect.anything(),
        { name: 'beta', path: '~/mnt/beta', repo: 'owner/beta', visibility: 'private', tags: ['live', 'vault'] },
        expect.anything(),
        { name: 'delta', path: '~/repos/delta', tags: ['live'] },
      ],
    });
  });
});
