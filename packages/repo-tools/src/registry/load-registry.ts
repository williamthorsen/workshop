import path from 'node:path';

import type { EntryFields, ExemptRepo } from './parse-tier.ts';
import { BASE_REGISTRY_PATH, LOCAL_REGISTRY_PATH, readRegistry, type TierSource } from './registry.ts';

/**
 * Reads the repo registry, the local tier merged over the base by `name`, and returns its entries: base entries in
 * file order, then the entries that only the local tier names. A local entry replaces each key of the base entry that
 * it declares, lists included. Paths are returned as written, so a `~` path is not expanded.
 *
 * The base defaults to `~/.config/repos.yaml` and the local tier to `~/.config/repos.local.yaml`, under `home` or else
 * `HOME`; a missing default file is an empty tier, and a file that the options name must exist. `localFile: false`
 * reads no local tier.
 *
 * @throws {Error} When a tier cannot be read or merged, or the base's default needs a home directory that is unknown.
 */
export function loadRegistry(options: LoadRegistryOptions = {}): RegistryData[] {
  return loadRegistryContents(options).entries;
}

/**
 * Reads the repo registry as `loadRegistry` does, and returns its entries together with its exemptions, the local
 * tier's merged over the base's by repo and sorted by repo.
 *
 * @throws {Error} When a tier cannot be read or merged, or the base's default needs a home directory that is unknown.
 */
export function loadRegistryContents(options: LoadRegistryOptions = {}): RegistryContents {
  const home = options.home ?? process.env['HOME'] ?? '';
  if (options.file === undefined && home === '') {
    throw new Error(`cannot find the default registry ~/${BASE_REGISTRY_PATH}: HOME is unset or empty; pass file`);
  }
  const base: TierSource = {
    file: options.file ?? path.join(home, BASE_REGISTRY_PATH),
    isRequired: options.file !== undefined,
  };
  let local: TierSource | undefined;
  if (typeof options.localFile === 'string') local = { file: options.localFile, isRequired: true };
  else if (options.localFile === undefined && home !== '') {
    local = { file: path.join(home, LOCAL_REGISTRY_PATH), isRequired: false };
  }

  const registry = readRegistry(base, local);
  if (typeof registry === 'string') throw new TypeError(registry);
  const entries = registry.entries.map(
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
  return { entries, exempt: registry.exempt };
}

/** The files from which `loadRegistry` reads, and the home directory under which it finds the defaults. */
export interface LoadRegistryOptions {
  /** The base registry, which must exist. */
  file?: string;
  /** The home directory under which the default files lie, in place of `HOME`. */
  home?: string;
  /** The local registry, which must exist, or `false` to read no local tier. */
  localFile?: string | false;
}

/** A registry's merged entries and exemptions. */
export interface RegistryContents {
  entries: RegistryData[];
  exempt: ExemptRepo[];
}

/** One merged registry entry, with each list empty when the entry does not declare it. */
export type RegistryData = EntryFields;
