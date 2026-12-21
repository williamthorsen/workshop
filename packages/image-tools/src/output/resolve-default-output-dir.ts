import path from 'node:path';

/** The directory under the user's cache that holds every project's runs. */
export const CACHE_SUBDIR = 'thor-image';

/**
 * Returns the directory in which a project's runs go when neither `--output-dir` nor the spec gives one:
 * `<cache>/thor-image/<projectName>`, where `<cache>` is `$XDG_CACHE_HOME` when it is an absolute path, as the XDG
 * Base Directory spec requires, and `<homeDir>/.cache` otherwise.
 */
export function resolveDefaultOutputDir(input: {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly homeDir: string;
  readonly projectName: string;
}): string {
  const { env, homeDir, projectName } = input;
  const xdgCacheHome = env['XDG_CACHE_HOME'];
  const cacheRoot =
    xdgCacheHome !== undefined && path.isAbsolute(xdgCacheHome) ? xdgCacheHome : path.join(homeDir, '.cache');
  return path.join(cacheRoot, CACHE_SUBDIR, projectName);
}
