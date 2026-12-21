import { describe, expect, it } from 'vitest';

import { resolveDefaultOutputDir } from '../resolve-default-output-dir.ts';

describe(resolveDefaultOutputDir, () => {
  it('uses an absolute XDG_CACHE_HOME', () => {
    expect(
      resolveDefaultOutputDir({ env: { XDG_CACHE_HOME: '/var/cache' }, homeDir: '/home/me', projectName: 'site' }),
    ).toBe('/var/cache/thor-image/site');
  });

  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['relative', 'cache'],
  ])('falls back to ~/.cache when XDG_CACHE_HOME is %s', (_label, value) => {
    expect(resolveDefaultOutputDir({ env: { XDG_CACHE_HOME: value }, homeDir: '/home/me', projectName: 'site' })).toBe(
      '/home/me/.cache/thor-image/site',
    );
  });
});
