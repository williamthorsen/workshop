import { describe, expect, it } from 'vitest';

import { resolveCloneDir, resolveCloneRoot, resolveSeedDir } from '../profile-paths.ts';

describe(resolveSeedDir, () => {
  it('keys the seed by the archive label under the home directory', () => {
    expect(resolveSeedDir('/home/demo', 'demos')).toBe('/home/demo/.local/share/thor-demo/chrome-profiles/demos');
  });
});

describe(resolveCloneDir, () => {
  it('places each demo clone under the archive label, apart from the seed', () => {
    expect(resolveCloneRoot('/home/demo', 'demos')).toBe('/home/demo/.local/share/thor-demo/demo-profiles/demos');
    expect(resolveCloneDir('/home/demo', 'demos', 'tour')).toBe(
      '/home/demo/.local/share/thor-demo/demo-profiles/demos/tour',
    );
  });
});
