import { symlinkSync } from 'node:fs';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { runsScript } from '../runsScript.ts';

describe(runsScript, () => {
  it('accepts a link to the script', () => {
    using tree = createTempTree({ 'pkg/bin/thor-secret.js': '' });
    symlinkSync(tree.resolve('pkg/bin/thor-secret.js'), tree.resolve('thor-secret'));

    expect(runsScript(tree.resolve('thor-secret'), tree.resolve('pkg/bin/thor-secret.js'))).toBe(true);
  });

  it('accepts a launcher that names the script', () => {
    using tree = createTempTree({ 'pkg/bin/thor-secret.js': '' });
    const script = tree.resolve('pkg/bin/thor-secret.js');
    tree.write('thor-secret', `#!/bin/sh\nexec node '${script}' "$@"\n`);

    expect(runsScript(tree.resolve('thor-secret'), script)).toBe(true);
  });

  it('rejects a launcher that names another install of the script', () => {
    using tree = createTempTree({ 'old/bin/thor-secret.js': '', 'new/bin/thor-secret.js': '' });
    tree.write('thor-secret', `#!/bin/sh\nexec node '${tree.resolve('old/bin/thor-secret.js')}' "$@"\n`);

    expect(runsScript(tree.resolve('thor-secret'), tree.resolve('new/bin/thor-secret.js'))).toBe(false);
  });

  it('rejects a program that does not exist', () => {
    using tree = createTempTree({ 'pkg/bin/thor-secret.js': '' });

    expect(runsScript(tree.resolve('absent'), tree.resolve('pkg/bin/thor-secret.js'))).toBe(false);
  });
});
