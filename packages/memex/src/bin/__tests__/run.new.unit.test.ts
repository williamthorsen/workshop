import fs from 'node:fs';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { renderManifest } from '../../test-utils/store-files.ts';
import type { RunEffects } from '../run.ts';
import { type BufferedRun, runWithBuffers } from '../test-utils/runWithBuffers.ts';

const RECORD_PATH = /^records\/assertion\/a-fact--[0-9A-HJKMNP-TV-Z]{26}\.md$/;

describe('memex record create', () => {
  it('prints the path of the record that it writes', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const { exitCode, stderr, stdout } = await runNew(tree, ['assertion', '--title', 'A fact']);

    expect({ exitCode, stderr }).toStrictEqual({ exitCode: 0, stderr: '' });
    expect(stdout.trimEnd()).toMatch(RECORD_PATH);
    expect(fs.existsSync(tree.resolve(stdout.trimEnd()))).toBe(true);
  });

  it('reads the record from stdin when given --from -', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const { exitCode, stdout } = await runNew(tree, ['assertion', '--from', '-'], '---\ntitle: A fact\n---\nBody.\n');

    expect(exitCode).toBe(0);
    expect(fs.readFileSync(tree.resolve(stdout.trimEnd()), 'utf8')).toMatch(
      /\ntitle: A fact\n(?:.+\n)*---\n\nBody\.\n$/,
    );
  });

  it('prints the path and the id as JSON', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const { exitCode, stdout } = await runNew(tree, ['assertion', '--title', 'A fact', '--json']);

    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toStrictEqual({
      path: expect.stringMatching(RECORD_PATH),
      id: expect.stringMatching(/^[0-9A-HJKMNP-TV-Z]{26}$/),
      warnings: [],
    });
  });

  it('prints the findings on stderr and fails, without writing, for an undeclared record type', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const { exitCode, stderr, stdout } = await runNew(tree, ['widget', '--title', 'A widget']);

    expect({ exitCode, stdout }).toStrictEqual({ exitCode: 1, stdout: '' });
    expect(stderr).toBe('store.yaml: error unknown-record-type: The store does not declare the record type widget.\n');
    expect(fs.existsSync(tree.resolve('records'))).toBe(false);
  });

  it('prints the findings of a refused write as JSON and fails', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const { exitCode, stderr, stdout } = await runNew(tree, ['entity', '--title', 'Nobody', '--json']);

    expect({ exitCode, stderr }).toStrictEqual({ exitCode: 1, stderr: '' });
    expect(JSON.parse(stdout)).toStrictEqual({
      findings: expect.arrayContaining([expect.objectContaining({ field: 'kind', severity: 'error', store: '.' })]),
    });
  });

  it('rejects an input that cannot be read as a usage error', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const { exitCode, stderr } = await runNew(tree, ['assertion', '--from', 'absent.md']);

    expect(exitCode).toBe(2);
    expect(stderr).toMatch(/--from absent\.md: no such file/);
  });

  it('requires the record type', async () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });

    const { exitCode } = await runNew(tree, ['--title', 'A fact']);

    expect(exitCode).toBe(2);
  });
});

// region | Helpers

/**
 * Runs `memex record create` from the tree's root, with stdin supplied by the test, or refused when it supplies
 * none.
 */
function runNew(tree: TempTree, args: readonly string[], stdin?: string): Promise<BufferedRun> {
  const effects: RunEffects = {
    cwd: () => tree.dir,
    now: () => new Date('2026-01-01T00:00:00Z'),
    readStdin: () =>
      stdin === undefined ? Promise.reject(new Error('Unexpected stdin read')) : Promise.resolve(stdin),
    resolveVersion: () => '0.0.0',
  };
  return runWithBuffers(['record', 'create', ...args], effects);
}

// endregion | Helpers
