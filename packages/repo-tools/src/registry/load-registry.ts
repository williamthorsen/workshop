import path from 'node:path';

import {
  BASE_REGISTRY_PATH,
  type EntryFields,
  LOCAL_REGISTRY_PATH,
  readRegistry,
  type TierSource,
} from './registry.ts';

/**
 * Reads the repo registry, the local tier merged over the base by `name`, and returns its entries: base entries in
 * file order, then the entries that only the local tier names. A local entry replaces each key of the base entry that
 * it declares, lists included. Paths are returned as written, so a `~` path is not expanded.
 *
 * The base defaults to `~/.config/repos.yaml` and the local tier to `~/.config/repos.local.yaml`, under `home` or else
 * `HOME`; a missing default file is an empty tier, and a file that the options name must exist.
 *
 * @throws {Error} When a tier cannot be read or merged, or the base's default needs a home directory that is unknown.
 */
export function loadRegistry(options: LoadRegistryOptions = {}): RegistryData[] {
  const home = options.home ?? process.env['HOME'] ?? '';
  if (options.file === undefined && home === '') {
    throw new Error(`cannot find the default registry ~/${BASE_REGISTRY_PATH}: HOME is unset or empty; pass file`);
  }
  const base: TierSource = {
    file: options.file ?? path.join(home, BASE_REGISTRY_PATH),
    isRequired: options.file !== undefined,
  };
  let local: TierSource | undefined;
  if (options.localFile !== undefined) local = { file: options.localFile, isRequired: true };
  else if (home !== '') local = { file: path.join(home, LOCAL_REGISTRY_PATH), isRequired: false };

  const registry = readRegistry(base, local);
  if (typeof registry === 'string') throw new TypeError(registry);
  return registry.entries.map(
    ({ formerPaths, name, path: entryPath, prefix, repo, runner, stack, tags, visibility }) => ({
      formerPaths,
      name,
      path: entryPath,
      prefix,
      repo,
      runner,
      stack,
      tags,
      visibility,
    }),
  );
}

/** The files from which `loadRegistry` reads, and the home directory under which it finds the defaults. */
export interface LoadRegistryOptions {
  /** The base registry, which must exist. */
  file?: string;
  /** The home directory under which the default files lie, in place of `HOME`. */
  home?: string;
  /** The local registry, which must exist. */
  localFile?: string;
}

/** One merged registry entry, with each list empty when the entry does not declare it. */
export type RegistryData = EntryFields;
