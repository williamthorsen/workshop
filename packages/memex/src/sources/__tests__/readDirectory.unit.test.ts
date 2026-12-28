import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { readDirectory } from '../readDirectory.ts';

describe(readDirectory, () => {
  it('lists the files outside a git work tree, omitting dot files and dot folders', async () => {
    using tree = createTempTree(
      {
        'store.yaml': 'id: x\n',
        'records/people/jane.md': '---\n---\n',
        'records/.DS_Store': '',
        '.hidden/notes.md': '',
      },
      { prefix: 'memex-dir-' },
    );

    await expect(readDirectory(tree.dir).listFiles()).resolves.toStrictEqual(['records/people/jane.md', 'store.yaml']);
  });

  it('reads text and bytes', async () => {
    using tree = createTempTree({ 'files/a.bin': new Uint8Array([0, 255]), 'b.md': 'text' }, { prefix: 'memex-dir-' });
    const source = readDirectory(tree.dir);

    await expect(source.readFile('b.md')).resolves.toBe('text');
    await expect(source.readBytes('files/a.bin')).resolves.toStrictEqual(new Uint8Array([0, 255]));
  });
});
