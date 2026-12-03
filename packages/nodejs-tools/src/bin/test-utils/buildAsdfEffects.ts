import type { PackageManagerPin, StrandedAsdfShim } from '@williamthorsen/toolbelt.nodejs/candidate';

import type { PnpmProvider } from '../resolvePnpmProvider.ts';
import type { ThorNodeEffects } from '../thor-node-effects.ts';
import { buildThorNodeEffects } from './buildThorNodeEffects.ts';

export const DATA_DIR = '/Users/me/.asdf';
export const EXEC_PATH = `${DATA_DIR}/installs/nodejs/24.20.0/bin/node`;
export const PIN: PackageManagerPin = {
  dir: '/repo',
  manifestPath: '/repo/package.json',
  spec: 'pnpm@12.4.0+sha512.abc',
};
export const SHIM_PATH = `${DATA_DIR}/shims/pnpm`;
export const VERSION = '9.9.9';

export const COREPACK_PROVIDER: PnpmProvider = { kind: 'corepack', nodeVersion: '24.20.0', path: SHIM_PATH };

/** Builds effects under an asdf-managed node 24.20.0 whose detection returns the given shims. */
export function buildAsdfEffects(shims: StrandedAsdfShim[] = [], pathDirs: string[] = []): ThorNodeEffects {
  return buildThorNodeEffects({
    cwd: '/repo/packages/lib',
    execPath: EXEC_PATH,
    findPin: () => PIN,
    homeDir: '/Users/me',
    listStrandedShims: () => shims,
    pathDirs,
    resolvePnpmProvider: () => COREPACK_PROVIDER,
    resolveVersion: () => VERSION,
    runPnpmVersion: () => ({ version: '12.4.0' }),
  });
}
