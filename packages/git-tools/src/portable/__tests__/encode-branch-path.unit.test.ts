import { describe, expect, it } from 'vitest';

import { encodeBranchPath } from '../encode-branch-path.ts';

describe(encodeBranchPath, () => {
  it.each([
    ['main', 'main'],
    ['feature/foo', 'feature/foo'],
    ['user/feature/foo-1.2_x', 'user/feature/foo-1.2_x'],
    ['fix/#12', 'fix/%2312'],
    ['100%', '100%25'],
    ['why?', 'why%3F'],
    ['a&b+c', 'a%26b%2Bc'],
    ['café/naïve', 'caf%C3%A9/na%C3%AFve'],
  ])('encodes %s as %s', (name, expected) => {
    expect(encodeBranchPath(name)).toBe(expected);
  });
});
