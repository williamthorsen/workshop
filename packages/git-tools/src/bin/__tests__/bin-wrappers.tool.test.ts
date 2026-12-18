import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { createTempTree, type TempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

const BIN_NAMES = ['git-repo-url', 'thor-git'];

describe.each(BIN_NAMES)('%s wrapper', (binName) => {
  const BUILD_ENTRY = `dist/esm/bin/${binName}.js`;
  const WRAPPER_ENTRY = `bin/${binName}.js`;
  const WRAPPER_SOURCE = fs.readFileSync(path.join(import.meta.dirname, '../../../', WRAPPER_ENTRY), 'utf8');

  it('reports the absent build and names the command that produces it', () => {
    using tree = createTempTree({ [WRAPPER_ENTRY]: WRAPPER_SOURCE });

    const { status, stderr } = runWrapper(tree, WRAPPER_ENTRY);

    expect(status).toBe(1);
    expect(stderr).toMatch(new RegExp(`^${binName}: build output not found`));
    expect(stderr).toMatch(/nmr build/);
  });

  it('reports a load failure when the build is present and one of its imports is not', () => {
    using tree = createTempTree({
      [WRAPPER_ENTRY]: WRAPPER_SOURCE,
      [BUILD_ENTRY]: "import './absent.js';\n",
    });

    const { status, stderr } = runWrapper(tree, WRAPPER_ENTRY);

    expect(status).toBe(1);
    expect(stderr).toMatch(new RegExp(`^${binName}: failed to load`));
    // The absence is the assertion: The gate reads the entry file, whereas the error code that it would otherwise
    // key on fires for any unresolved module in the graph.
    expect(stderr).not.toMatch(/build output not found/);
  });

  it('passes a failure to the crash handler once the entry has installed one', () => {
    using tree = createTempTree({
      [WRAPPER_ENTRY]: WRAPPER_SOURCE,
      [BUILD_ENTRY]: [
        "process.on('uncaughtException', (error) => {",
        '  process.stderr.write(`handled: ${error.message}\\n`, () => process.exit(1));',
        '});',
        'await Promise.resolve();',
        "throw new Error('boom');",
        '',
      ].join('\n'),
    });

    const { status, stderr } = runWrapper(tree, WRAPPER_ENTRY);

    expect(status).toBe(1);
    expect(stderr).toBe('handled: boom\n');
  });
});

// region | Helpers

/** Runs the wrapper written into a tree, returning what the process wrote to stderr and exited with. */
function runWrapper(tree: TempTree, wrapperEntry: string): { status: number | null; stderr: string } {
  const { status, stderr } = spawnSync(process.execPath, [tree.resolve(wrapperEntry)], { encoding: 'utf8' });

  return { status, stderr };
}

// endregion | Helpers
