import path from 'node:path';

/** The directory, relative to the home directory, that holds each repository's per-demo clones of its seed. */
export const CLONE_PROFILES_DIR = '.local/share/thor-demo/demo-profiles';

/** The directory, relative to the home directory, that holds each repository's seed profile. */
export const SEED_PROFILES_DIR = '.local/share/thor-demo/chrome-profiles';

/** Returns the clone of the seed on which the demo named `demoName` records. */
export function resolveCloneDir(homeDir: string, archiveLabel: string, demoName: string): string {
  return path.join(resolveCloneRoot(homeDir, archiveLabel), demoName);
}

/** Returns the directory that holds every clone of the repository whose takes are archived under `archiveLabel`. */
export function resolveCloneRoot(homeDir: string, archiveLabel: string): string {
  return path.join(homeDir, CLONE_PROFILES_DIR, archiveLabel);
}

/** Returns the seed profile, on which `login` signs in, of the repository archived under `archiveLabel`. */
export function resolveSeedDir(homeDir: string, archiveLabel: string): string {
  return path.join(homeDir, SEED_PROFILES_DIR, archiveLabel);
}
