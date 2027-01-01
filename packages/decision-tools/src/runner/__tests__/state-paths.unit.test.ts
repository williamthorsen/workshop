import { describe, expect, it } from 'vitest';

import { resolveStateDir } from '../state-paths.ts';

describe(resolveStateDir, () => {
  it('honours an absolute XDG_STATE_HOME', () => {
    expect(resolveStateDir({ XDG_STATE_HOME: '/xdg' }, '/home/u')).toBe('/xdg/decision-tools');
  });

  it('defaults to ~/.local/state, ignoring a relative XDG_STATE_HOME', () => {
    expect(resolveStateDir({ XDG_STATE_HOME: 'state' }, '/home/u')).toBe('/home/u/.local/state/decision-tools');
  });
});
