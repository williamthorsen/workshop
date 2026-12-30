import path from 'node:path';

import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { findStoreRoot } from '../findStoreRoot.ts';

describe(findStoreRoot, () => {
  it('if the start directory contains store.yaml, returns it', () => {
    using tree = createTempTree({ 'store.yaml': '' });

    expect(findStoreRoot(tree.dir)).toBe(tree.dir);
  });

  it('if an ancestor contains store.yaml, returns the nearest one', () => {
    using tree = createTempTree({ 'store.yaml': '', 'inner/store.yaml': '', 'inner/records/tasks/.keep': '' });

    expect(findStoreRoot(path.join(tree.dir, 'inner/records/tasks'))).toBe(path.join(tree.dir, 'inner'));
  });

  it('if no directory from the start upward contains store.yaml, returns undefined', () => {
    using tree = createTempTree({ 'records/.keep': '' });

    expect(findStoreRoot(path.join(tree.dir, 'records'))).toBeUndefined();
  });
});
