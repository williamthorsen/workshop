import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { listClones } from '../list-clones.ts';

const PROFILES = {
  'clones/.tour.partial-1/Local State': '{}',
  'clones/intro/Local State': '{}',
  'clones/tour/Local State': '{}',
};

describe(listClones, () => {
  it('lists each clone by demo, without copies in progress', () => {
    using tree = createTempTree(PROFILES);

    expect(listClones(tree.resolve('clones'))).toStrictEqual([
      { demo: 'intro', dir: tree.resolve('clones/intro') },
      { demo: 'tour', dir: tree.resolve('clones/tour') },
    ]);
  });

  it('returns an empty list when the clone root does not exist', () => {
    using tree = createTempTree({});

    expect(listClones(tree.resolve('clones'))).toStrictEqual([]);
  });
});
