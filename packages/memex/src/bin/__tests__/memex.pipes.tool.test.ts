import { spawnSync } from 'node:child_process';
import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { IDS, renderManifest, renderRecord } from '../../test-utils/store-files.ts';

const ENTRY_POINT = path.join(import.meta.dirname, '../memex.ts');

describe('memex over a pipe', () => {
  it('ends quietly when the reader exits before the output is written', () => {
    // The `sleep` lets the reader exit first, so the CLI writes to a pipe that is already closed.
    const { status, stderr } = runPipeline(`{ sleep 0.1; ${buildCommand(['--help'])}; echo "exit:$?" >&2; } | true`);

    expect(stderr).toBe('exit:0\n');
    expect(status).toBe(0);
  });

  it('writes every finding to a pipe that reads to the end', () => {
    using tree = createTempTree({
      'store.yaml': renderManifest(),
      [`records/x/same--${IDS.a}.md`]: renderRecord({ id: IDS.a }),
      [`records/y/same--${IDS.b}.md`]: renderRecord({ id: IDS.b }),
    });

    const { status, stdout } = runPipeline(
      `cd ${quoteForShell(tree.dir)} && ${buildCommand(['store', 'check'])} | cat`,
    );

    expect(status).toBe(0);
    expect(stdout.match(/warning duplicate-slug/g)).toHaveLength(2);
  });

  it('creates a record from a pipe, which check then passes', () => {
    using tree = createTempTree({ 'store.yaml': renderManifest() });
    const input = quoteForShell('---\ntitle: Piped in\n---\nThe body.\n');

    const { status, stderr, stdout } = runPipeline(
      `cd ${quoteForShell(tree.dir)} && printf '%s' ${input} | ${buildCommand(['record', 'create', 'assertion', '--from', '-'])} && ${buildCommand(['store', 'check'])}`,
    );

    expect(status).toBe(0);
    expect(stdout).toMatch(/^records\/assertion\/piped-in--[0-9A-Z]{26}\.md\n$/);
    expect(stderr).toBe('memex store check: .: 0 errors, 0 warnings\n');
  });
});

// region | Helpers

/** Renders the shell command that runs the CLI's TypeScript entry point, whose types node strips. */
function buildCommand(args: string[]): string {
  return [process.execPath, ENTRY_POINT, ...args].map(quoteForShell).join(' ');
}

/** Wraps a value for `bash -c`, so that a path holding a space or a quote survives. */
function quoteForShell(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

/**
 * Runs a shell pipeline, which puts a real OS pipe between the two processes. Piping one child's stdout
 * into another's stdin from here would route the bytes through this process, where neither end sees the other
 * close.
 */
function runPipeline(script: string): { status: number | null; stderr: string; stdout: string } {
  const { status, stderr, stdout } = spawnSync('bash', ['-c', script], { encoding: 'utf8' });

  return { status, stderr, stdout };
}

// endregion | Helpers
