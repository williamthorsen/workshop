import fs from 'node:fs';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { type Document, parseDocument, type YAMLMap } from 'yaml';

import { normalizePath } from '../portable/paths.ts';
import { EMPTY_REGISTRY_TEXT, type EntryFields, type ExemptRepo, type ParsedTier, parseTier } from './parse-tier.ts';

/** The path, relative to the home directory, of the default base tier. */
export const BASE_REGISTRY_PATH = '.config/repos.yaml';

/**
 * Narrows the entries to those whose `tags` contains `tag`, whose `stack` contains `stack`, and whose `runner` and
 * `visibility` equal the given values, each when given.
 */
export interface EntrySelection {
  runner?: string | undefined;
  stack?: string | undefined;
  tag?: string | undefined;
  visibility?: string | undefined;
}

/** Returns the first entry other than `entry` whose path, once normalized, is `target`, an already normalized path. */
export function findPathClaimant(
  entries: readonly RegistryEntry[],
  entry: RegistryEntry,
  target: string,
  home: string,
): RegistryEntry | undefined {
  return entries.find(
    (other) => other !== entry && other.path !== undefined && normalizePath(other.path, home) === target,
  );
}

/** The path, relative to the home directory, of the default local tier. */
export const LOCAL_REGISTRY_PATH = '.config/repos.local.yaml';

/**
 * Parses the text of a base tier and, when given, of a local tier merged over it, or returns a message naming why the
 * content is not a registry. A message about the local tier starts with `local tier: `.
 */
export function parseRegistry(text: string, localText?: string): Registry | string {
  const base = parseTier(text);
  if (typeof base === 'string') return base;
  const local = parseTier(localText ?? EMPTY_REGISTRY_TEXT);
  if (typeof local === 'string') return `local tier: ${local}`;
  const registry = buildRegistry(
    { ...base, file: undefined, isChanged: false, isPresent: true },
    { ...local, file: undefined, isChanged: false, isPresent: localText !== undefined },
  );
  if ('entries' in registry) return registry;
  return registry.scope === 'local' ? `local tier: ${registry.message}` : registry.message;
}

/** Returns an entry's fields as written, each key that the local tier declares replacing the base's. */
export function readEntryFields(entry: RegistryEntry): Record<string, unknown> {
  return { ...readNodeFields(entry.baseNode), ...readNodeFields(entry.localNode) };
}

/**
 * Reads the base tier and the local tier and merges them, or returns a message naming the file that cannot be read and
 * why. A missing file is an empty tier unless its source is required, and an absent local source is an empty tier.
 */
export function readRegistry(base: TierSource, local?: TierSource): Registry | string {
  const baseTier = readTier(base);
  if (typeof baseTier === 'string') return baseTier;
  const localTier = local === undefined ? buildEmptyTier(undefined) : readTier(local);
  if (typeof localTier === 'string') return localTier;
  const registry = buildRegistry(baseTier, localTier);
  if ('entries' in registry) return registry;
  let file = baseTier.file;
  if (registry.scope === 'local') file = localTier.file;
  else if (localTier.isPresent) file = `${baseTier.file} merged with ${localTier.file}`;
  return `cannot read the registry ${file}: ${registry.message}`;
}

/**
 * A parsed registry: each tier, kept for writing back, the merged entries, base entries first, in file order, and the
 * merged exemptions, sorted by repo.
 */
export interface Registry {
  entries: RegistryEntry[];
  exempt: ExemptRepo[];
  tiers: Record<TierName, Tier>;
}

/**
 * One merged entry of the registry: each field from the local tier when that tier declares the key, else from the
 * base, with the YAML node of each tier that declares the entry.
 */
export interface RegistryEntry extends EntryFields {
  baseNode: YAMLMap | undefined;
  localNode: YAMLMap | undefined;
}

/** Returns the entries that the selection matches, in registry order. */
export function selectEntries(entries: readonly RegistryEntry[], selection: EntrySelection): RegistryEntry[] {
  return entries.filter(
    (entry) =>
      (selection.tag === undefined || entry.tags.includes(selection.tag)) &&
      (selection.stack === undefined || entry.stack.includes(selection.stack)) &&
      (selection.visibility === undefined || entry.visibility === selection.visibility) &&
      (selection.runner === undefined || entry.runner === selection.runner),
  );
}

/** One tier of the registry: its file, its document, and whether the file exists and a write has changed it. */
export interface Tier {
  document: Document;
  file: string | undefined;
  isChanged: boolean;
  isPresent: boolean;
}

/** The tiers, in merge order. */
export const TIER_NAMES: readonly TierName[] = ['base', 'local'];

/** The two tiers of the registry, in the order in which they are merged. */
export type TierName = 'base' | 'local';

/** A tier file to read, and whether its absence is an error. */
export interface TierSource {
  file: string;
  isRequired: boolean;
}

// region | Helpers

/** Each key of `EntryFields`, which the merge takes from the local tier when that tier declares it. */
const ENTRY_KEYS = [
  'formerPaths',
  'name',
  'path',
  'prefix',
  'repo',
  'runner',
  'stack',
  'tags',
  'visibility',
] as const satisfies readonly (keyof EntryFields)[];

/** A failure to merge the tiers: a problem with the local tier alone, or with the merged entries. */
interface MergeFailure {
  message: string;
  scope: 'local' | 'merged';
}

/** Returns an empty tier for a file that does not exist, or for an absent local source when `file` is undefined. */
function buildEmptyTier(file: string | undefined): Tier & ParsedTier {
  return {
    document: parseDocument(EMPTY_REGISTRY_TEXT),
    entries: [],
    exempt: [],
    file,
    isChanged: false,
    isPresent: false,
  };
}

/**
 * Merges the local tier's entries over the base's by name, and its exemptions over the base's by repo, or returns the
 * failure. A local entry with a new name is added after the base entries, and one with a base name replaces each key
 * that it declares.
 */
function buildRegistry(base: Tier & ParsedTier, local: Tier & ParsedTier): Registry | MergeFailure {
  const entries: RegistryEntry[] = base.entries.map(({ fields, node }) => ({
    ...fields,
    baseNode: node,
    localNode: undefined,
  }));
  const seenLocalNames = new Map<string, number>();
  for (const [index, { fields, node }] of local.entries.entries()) {
    const position = index + 1;
    if (fields.name === undefined) {
      return { message: `entry ${position} has no name, by which a local entry matches or adds one`, scope: 'local' };
    }
    const earlier = seenLocalNames.get(fields.name);
    if (earlier !== undefined) {
      return { message: `entries ${earlier} and ${position} both name ${fields.name}`, scope: 'local' };
    }
    seenLocalNames.set(fields.name, position);
    const matches = entries.filter((candidate) => candidate.baseNode !== undefined && candidate.name === fields.name);
    if (matches.length > 1) {
      return {
        message: `entry ${position} (${fields.name}) matches ${matches.length} entries of the base`,
        scope: 'local',
      };
    }
    const [match] = matches;
    if (match === undefined) {
      entries.push({ ...fields, baseNode: undefined, localNode: node });
    } else {
      for (const key of ENTRY_KEYS) {
        if (node.has(key)) Object.assign(match, { [key]: fields[key] });
      }
      match.localNode = node;
    }
  }
  const duplicate = findDuplicatePrefix(entries);
  if (duplicate !== undefined) return { message: duplicate, scope: 'merged' };
  return {
    entries,
    exempt: mergeExempt(base.exempt, local.exempt),
    tiers: {
      base: { document: base.document, file: base.file, isChanged: false, isPresent: base.isPresent },
      local: { document: local.document, file: local.file, isChanged: false, isPresent: local.isPresent },
    },
  };
}

/** Names an entry by its 1-based position, followed by its name when it has one. */
function describeEntry(index: number, entry: RegistryEntry): string {
  return entry.name === undefined ? String(index + 1) : `${index + 1} (${entry.name})`;
}

/** Returns a message naming the first two entries whose prefixes are equal regardless of case, or `undefined`. */
function findDuplicatePrefix(entries: readonly RegistryEntry[]): string | undefined {
  const seen = new Map<string, { entry: RegistryEntry; index: number; prefix: string }>();
  for (const [index, entry] of entries.entries()) {
    if (entry.prefix === undefined) continue;
    const key = entry.prefix.toLowerCase();
    const earlier = seen.get(key);
    if (earlier !== undefined) {
      return `entries ${describeEntry(earlier.index, earlier.entry)} and ${describeEntry(index, entry)} declare the same prefix: '${earlier.prefix}' and '${entry.prefix}'`;
    }
    seen.set(key, { entry, index, prefix: entry.prefix });
  }
  return undefined;
}

/** Reports whether an error is the one that a read of a missing file throws. */
function isMissingFileError(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

/**
 * Returns the base's exemptions with each local one added or, for a repo equal regardless of case, replacing the base's,
 * sorted by repo.
 */
function mergeExempt(base: readonly ExemptRepo[], local: readonly ExemptRepo[]): ExemptRepo[] {
  const merged = new Map(base.map((exemption) => [exemption.repo.toLowerCase(), exemption]));
  for (const exemption of local) merged.set(exemption.repo.toLowerCase(), exemption);
  return merged
    .values()
    .toArray()
    .toSorted((left, right) => left.repo.localeCompare(right.repo));
}

/** Returns a node's fields as plain data, or an empty object for an absent node. */
function readNodeFields(node: YAMLMap | undefined): Record<string, unknown> {
  const value: unknown = node?.toJSON();
  return typeof value === 'object' && value !== null ? { ...value } : {};
}

/** Reads one tier's file, or returns a message naming why it cannot. */
function readTier(source: TierSource): (Tier & ParsedTier) | string {
  let text: string;
  try {
    text = fs.readFileSync(source.file, 'utf8');
  } catch (error) {
    if (!isMissingFileError(error)) return `cannot read the registry ${source.file}: ${describeError(error)}`;
    if (source.isRequired) return `registry not found: ${source.file}`;
    return buildEmptyTier(source.file);
  }
  const tier = parseTier(text);
  if (typeof tier === 'string') return `cannot read the registry ${source.file}: ${tier}`;
  return { ...tier, file: source.file, isChanged: false, isPresent: true };
}

// endregion | Helpers
