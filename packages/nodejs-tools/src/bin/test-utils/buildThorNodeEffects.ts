import type { ThorNodeEffects } from '../thor-node-effects.ts';

/**
 * Builds effects that find nothing and do nothing: no pin, no pnpm, no stranded shims, no file tracked by git, and the
 * clock at the epoch. The overrides replace any of them.
 */
export function buildThorNodeEffects(overrides: Partial<ThorNodeEffects> = {}): ThorNodeEffects {
  return {
    cwd: '/work',
    execPath: '/usr/local/bin/node',
    findPin: () => {},
    findTrackedFiles: () => ({ tracked: false }),
    homeDir: '/home',
    listStrandedShims: () => [],
    now: () => 0,
    pathDirs: [],
    resolvePnpmProvider: () => ({ kind: 'absent' }),
    resolveVersion: () => '0.0.0',
    runPnpmVersion: () => ({ failure: 'not run' }),
    ...overrides,
  };
}
