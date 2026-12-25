import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { beforeAll, describe, expect, it } from 'vitest';

const packageDir = path.resolve(import.meta.dirname, '../..');

/**
 * Guards what the published tarball includes. A consuming repo receives the rulebook only from the tarball, so this is
 * the one check that a dropped `agents` entry in `files` fails.
 */
describe('published tarball', () => {
  let packedPaths: string[];

  beforeAll(() => {
    packedPaths = listPackedPaths();
  }, 120_000);

  it('includes the CodeAssembly content root declared by codeassembly.content', () => {
    expect(packedPaths).toContain('agents/guidance/rulebooks/secret-handling-conventions.md');
  });
});

// region | Helpers

/** Narrows `pnpm pack --json` output to the one field that this test reads. */
function isPackReport(value: unknown): value is { files: { path: string }[] } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'files' in value &&
    Array.isArray(value.files) &&
    value.files.every(
      (file: unknown) => typeof file === 'object' && file !== null && 'path' in file && typeof file.path === 'string',
    )
  );
}

/**
 * Returns the package-root-relative paths that `pnpm pack` would publish. Scripts are skipped so that `prepare` does
 * not compile the package as a side effect of a question about `files`; `pnpm pack` rejects a bare `--ignore-scripts`,
 * hence the `--config` form.
 */
function listPackedPaths(): string[] {
  const stdout = execFileSync('pnpm', ['pack', '--dry-run', '--json', '--config.ignore-scripts=true'], {
    cwd: packageDir,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });

  const parsed: unknown = JSON.parse(stdout);
  if (!isPackReport(parsed)) {
    throw new Error(`pnpm pack --json returned no file list: ${stdout}`);
  }
  return parsed.files.map((file) => file.path);
}

// endregion | Helpers
