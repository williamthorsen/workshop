import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { type Document, isMap, isScalar, isSeq, parseDocument, type YAMLMap } from 'yaml';

import { normalizePath } from '../portable/paths.ts';

/**
 * Adds an entry under `repos` of a tier, the base by default, writing `repo`, `visibility`, `runner`, and `stack` only
 * when each has a value.
 */
export function appendEntry(registry: Registry, entry: NewEntry, tierName: TierName = 'base'): void {
  const tier = registry.tiers[tierName];
  const fields: Record<string, unknown> = { name: entry.name, path: entry.path };
  if (entry.repo !== undefined) fields['repo'] = entry.repo;
  if (entry.visibility !== undefined) fields['visibility'] = entry.visibility;
  if (entry.runner !== undefined) fields['runner'] = entry.runner;
  if (entry.stack.length > 0) fields['stack'] = [...entry.stack];
  const node = tier.document.createNode(fields);
  if (isMap(node)) {
    const stack = node.get('stack', true);
    if (isSeq(stack)) stack.flow = true;
  }
  const repos = tier.document.get('repos', true);
  if (isSeq(repos)) {
    repos.add(node);
  } else {
    tier.document.set('repos', tier.document.createNode([node]));
  }
  tier.isChanged = true;
}

/**
 * Returns a message refusing a write to a file whose resolved path is in a checkout on the `live` branch, or whose
 * path or branch cannot be determined, or `undefined` when the write may proceed. A file that does not exist yet is
 * judged by its directory, which must exist. A file outside any git checkout, or in a checkout whose HEAD is detached,
 * may be written. The refusal suggests `flag` for naming a copy in a branch worktree.
 */
export function assertWritable(
  file: string,
  readBranch: (dir: string) => { branch: string | undefined } | { failure: string },
  flag = '--file',
): string | undefined {
  let resolved: string;
  try {
    resolved = resolveWritePath(file);
  } catch (error) {
    return `cannot resolve ${file}: ${describeError(error)}`;
  }
  const outcome = readBranch(path.dirname(resolved));
  if ('failure' in outcome) {
    return `cannot tell whether ${resolved} is in a worktree on the live branch: ${outcome.failure}`;
  }
  if (outcome.branch !== 'live') return undefined;
  return `${file} resolves to ${resolved}, which is in a worktree on the live branch; pass ${flag} <branch worktree copy> to write the registry in a branch worktree`;
}

/** The path, relative to the home directory, of the default base tier. */
export const BASE_REGISTRY_PATH = '.config/repos.yaml';

/** The typed fields of an entry. */
export interface EntryFields {
  formerPaths: string[];
  name: string | undefined;
  path: string | undefined;
  prefix: string | undefined;
  repo: string | undefined;
  runner: string | undefined;
  stack: string[];
  tags: string[];
  visibility: string | undefined;
}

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

/** A GitHub repo that the registry keeps out of the `unregistered` report on purpose, and why. */
export interface ExemptRepo {
  reason: string;
  /** The repo's `owner/name` path, as the tier that supplies the exemption writes it. */
  repo: string;
}

/** The fields of an entry that are derived from GitHub. */
export interface GitHubFields {
  runner: string | undefined;
  visibility: string | undefined;
}

/** Returns the tiers that a write has changed since the registry was read, base first. */
export function listChangedTiers(registry: Registry): TierName[] {
  return TIER_NAMES.filter((name) => registry.tiers[name].isChanged);
}

/** The path, relative to the home directory, of the default local tier. */
export const LOCAL_REGISTRY_PATH = '.config/repos.local.yaml';

/** The fields of an entry that `appendEntry` writes. */
export interface NewEntry extends Partial<GitHubFields> {
  name: string;
  path: string;
  repo: string | undefined;
  stack: readonly string[];
}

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
 * Sets an entry's `path` to `newPath` and appends the path that it replaces to `formerPaths`, a flow list placed after
 * `path` when the entry lacks one, in the tier that `resolveMoveTier` names. A former path equal to `newPath`, or
 * already in the list, is not appended. A `formerPaths` that the tier lacks starts from the entry's merged list, so
 * that a local list keeps the base's history.
 */
export function recordMove(registry: Registry, entry: RegistryEntry, newPath: string): void {
  const tierName = resolveMoveTier(entry);
  const tier = registry.tiers[tierName];
  const node = selectNode(entry, tierName);
  const oldPath = entry.path;
  if (writeScalar(node, 'path', newPath, ['name'])) tier.isChanged = true;
  entry.path = newPath;
  if (oldPath === undefined || oldPath === newPath || entry.formerPaths.includes(oldPath)) return;

  const formerPaths = [...entry.formerPaths, oldPath];
  const existing = node.get('formerPaths', true);
  if (isSeq(existing)) {
    existing.add(tier.document.createNode(oldPath));
  } else {
    const list = tier.document.createNode(formerPaths);
    list.flow = true;
    node.set('formerPaths', list);
    moveKeyAfter(node, 'formerPaths', 'path');
  }
  tier.isChanged = true;
  entry.formerPaths = formerPaths;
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

/**
 * Returns the tier to which `move` writes an entry's `path` and `formerPaths`: the local tier when the local entry
 * declares either key, else the tier that defines the entry.
 */
export function resolveMoveTier(entry: RegistryEntry): TierName {
  return resolveWriteTier(entry, MOVE_KEYS);
}

/**
 * Writes each changed tier beside its file, or beside the path that `targets` gives for it, and renames it into place,
 * in the form that `serializeRegistry` returns. A tier whose file does not exist yet is created.
 */
export function saveRegistry(registry: Registry, targets: Partial<Record<TierName, string>> = {}): void {
  for (const name of listChangedTiers(registry)) {
    const file = targets[name] ?? registry.tiers[name].file;
    if (file === undefined) throw new Error(`the ${name} tier has no file to write`);
    const resolved = resolveWritePath(file);
    const temporary = `${resolved}.${crypto.randomBytes(3).toString('hex')}`;
    fs.writeFileSync(temporary, serializeRegistry(registry, name), { flag: 'wx' });
    fs.renameSync(temporary, resolved);
    registry.tiers[name].isChanged = false;
  }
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

/**
 * Returns the text of a tier, the base by default, with each flow list unpadded and each value kept on one line,
 * whatever its length.
 */
export function serializeRegistry(registry: Registry, tierName: TierName = 'base'): string {
  return registry.tiers[tierName].document.toString({ flowCollectionPadding: false, lineWidth: 0 });
}

/** One tier of the registry: its file, its document, and whether the file exists and a write has changed it. */
export interface Tier {
  document: Document;
  file: string | undefined;
  isChanged: boolean;
  isPresent: boolean;
}

/** The two tiers of the registry, in the order in which they are merged. */
export type TierName = 'base' | 'local';

/** A tier file to read, and whether its absence is an error. */
export interface TierSource {
  file: string;
  isRequired: boolean;
}

/**
 * Sets an entry's `visibility` and `runner` in the tier that supplies each, or removes a key whose value is `undefined`
 * from every tier. A missing key is placed after `repo`, with `runner` after `visibility`, and an existing key keeps
 * its position.
 */
export function writeGitHubFields(registry: Registry, entry: RegistryEntry, fields: GitHubFields): void {
  writeEntryScalar(registry, entry, 'visibility', fields.visibility, ['repo']);
  writeEntryScalar(registry, entry, 'runner', fields.runner, ['visibility', 'repo']);
  entry.visibility = fields.visibility;
  entry.runner = fields.runner;
}

/**
 * Sets an entry's `stack` as a flow list in the tier that supplies it, or removes the key from every tier when the list
 * is empty. An entry whose `stack` already equals the list is left untouched, so that its formatting survives.
 */
export function writeStack(registry: Registry, entry: RegistryEntry, stack: readonly string[]): void {
  const tierName = resolveWriteTier(entry, ['stack']);
  const tier = registry.tiers[tierName];
  const node = selectNode(entry, tierName);
  if (stack.length === 0) {
    deleteEntryKey(registry, entry, 'stack');
  } else if (!isSameList(entry.stack, stack)) {
    const list = tier.document.createNode([...stack]);
    list.flow = true;
    node.set('stack', list);
    tier.isChanged = true;
  }
  entry.stack = [...stack];
}

// region | Helpers

/** The text of a registry without entries. */
const EMPTY_REGISTRY_TEXT = 'repos:\n';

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

/** The keys that `move` writes together. */
const MOVE_KEYS = ['formerPaths', 'path'];

/** The entries and exemptions of one tier and its document, before the merge. */
interface ParsedTier {
  document: Document;
  entries: TierEntry[];
  exempt: ExemptRepo[];
}

/** One entry of a single tier, with the node from which it was read. */
interface TierEntry {
  fields: EntryFields;
  node: YAMLMap;
}

/** The tiers, in merge order. */
const TIER_NAMES: readonly TierName[] = ['base', 'local'];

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
 * failure. A local entry with a new name is
 * added after the base entries, and one with a base name replaces each key that it declares.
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

/**
 * Removes a key from every tier that declares it on the entry, marking each such tier changed, so that removing a local
 * value does not expose the base's.
 */
function deleteEntryKey(registry: Registry, entry: RegistryEntry, key: string): void {
  for (const tierName of TIER_NAMES) {
    const node = tierName === 'base' ? entry.baseNode : entry.localNode;
    if (node?.delete(key) === true) registry.tiers[tierName].isChanged = true;
  }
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

/** Reports whether two lists hold the same strings in the same order. */
function isSameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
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

/** Moves a key of a map to the position after `anchor`, or leaves it last when the map lacks `anchor`. */
function moveKeyAfter(node: YAMLMap, key: string, anchor: string): void {
  const index = node.items.findIndex((pair) => readKey(pair.key) === key);
  const [moved] = index === -1 ? [] : node.items.splice(index, 1);
  if (moved === undefined) return;
  const anchorIndex = node.items.findIndex((pair) => readKey(pair.key) === anchor);
  node.items.splice(anchorIndex === -1 ? node.items.length : anchorIndex + 1, 0, moved);
}

/** Parses the text of one tier, or returns a message naming why its content is not a registry. */
function parseTier(text: string): ParsedTier | string {
  const document = parseDocument(text);
  if (document.errors.length > 0) return document.errors[0]?.message ?? 'invalid YAML';

  const exempt = readExempt(document.get('exempt', true));
  if (typeof exempt === 'string') return exempt;

  const repos = document.get('repos', true);
  if (repos === undefined || (isScalar(repos) && repos.value === null)) return { document, entries: [], exempt };
  if (!isSeq(repos)) return "'repos' is not a list";

  const entries: TierEntry[] = [];
  for (const [index, item] of repos.items.entries()) {
    if (!isMap(item)) return `entry ${index + 1} is not a mapping`;
    const fields = readEntry(item);
    if (typeof fields === 'string') return `entry ${index + 1}: ${fields}`;
    entries.push({ fields, node: item });
  }
  return { document, entries, exempt };
}

/** Reads the typed fields of one entry, or returns a message naming the first field that is malformed. */
function readEntry(node: YAMLMap): EntryFields | string {
  const problems: string[] = [];
  const fields: EntryFields = {
    formerPaths: readStringList('formerPaths'),
    name: readString('name'),
    path: readString('path'),
    prefix: readPrefix(),
    repo: readString('repo'),
    runner: readString('runner'),
    stack: readStringList('stack'),
    tags: readStringList('tags'),
    visibility: readString('visibility'),
  };
  return problems[0] ?? fields;

  /** Returns the optional `prefix`, recording a problem when it is empty or contains whitespace or a period. */
  function readPrefix(): string | undefined {
    const value = readString('prefix');
    if (value !== undefined && (value === '' || /[\s.]/.test(value))) {
      problems.push(`'prefix' must be a non-empty string without whitespace or a period`);
      return undefined;
    }
    return value;
  }

  /** Returns an optional string field, recording a problem when it is present and not a string. */
  function readString(key: string): string | undefined {
    const value: unknown = node.get(key);
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'string') return value;
    problems.push(`'${key}' is not a string`);
    return undefined;
  }

  /** Returns an optional list of strings, recording a problem when it is present and not one. */
  function readStringList(key: string): string[] {
    const value: unknown = node.get(key, true);
    if (value === undefined || (isScalar(value) && value.value === null)) return [];
    const items: unknown[] = isSeq(value) ? value.items.map((item) => (isScalar(item) ? item.value : item)) : [value];
    if (!isSeq(value) || items.some((item) => typeof item !== 'string')) {
      problems.push(`'${key}' is not a list of strings`);
      return [];
    }
    return items.filter((item) => typeof item === 'string');
  }
}

/**
 * Reads the optional `exempt` map of `owner/name` paths to reasons, or returns a message naming the first problem: a
 * value that is not a map, a key that is not an `owner/name` path, a reason that is not a non-blank string, or two keys
 * equal regardless of case.
 */
function readExempt(node: unknown): ExemptRepo[] | string {
  if (node === undefined || (isScalar(node) && node.value === null)) return [];
  if (!isMap(node)) return "'exempt' is not a map of repos to reasons";
  const exempt: ExemptRepo[] = [];
  const seen = new Map<string, string>();
  for (const pair of node.items) {
    const repo = readKey(pair.key);
    if (typeof repo !== 'string' || !/^[^\s/]+\/[^\s/]+$/.test(repo)) {
      return `exempt: ${String(repo)} is not an owner/name path`;
    }
    const reason: unknown = isScalar(pair.value) ? pair.value.value : pair.value;
    if (typeof reason !== 'string' || reason.trim() === '') return `exempt: ${repo} does not state a reason`;
    const earlier = seen.get(repo.toLowerCase());
    if (earlier !== undefined) return `exempt: ${earlier} and ${repo} name the same repo`;
    seen.set(repo.toLowerCase(), repo);
    exempt.push({ reason, repo });
  }
  return exempt.toSorted((left, right) => left.repo.localeCompare(right.repo));
}

/** Returns the name of a map key: A parsed key is a `Scalar`, and a key added by `set` is the bare string. */
function readKey(key: unknown): unknown {
  return isScalar(key) ? key.value : key;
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

/**
 * Returns the path at which a write to `file` lands: its resolved path when it exists, else the file's name in its
 * resolved directory. Throws when neither exists.
 */
function resolveWritePath(file: string): string {
  if (fs.existsSync(file)) return fs.realpathSync(file);
  return path.join(fs.realpathSync(path.dirname(file)), path.basename(file));
}

/**
 * Returns the tier to write for any of `keys`: the local tier when the local entry declares one of them, else the tier
 * that defines the entry.
 */
function resolveWriteTier(entry: RegistryEntry, keys: readonly string[]): TierName {
  if (entry.localNode !== undefined && keys.some((key) => entry.localNode?.has(key) === true)) return 'local';
  return entry.baseNode === undefined ? 'local' : 'base';
}

/** Returns the node of an entry in a tier that `resolveWriteTier` named, which therefore declares the entry. */
function selectNode(entry: RegistryEntry, tierName: TierName): YAMLMap {
  const node = tierName === 'base' ? entry.baseNode : entry.localNode;
  if (node === undefined) throw new Error(`entry ${entry.name ?? '(unnamed)'} has no node in the ${tierName} tier`);
  return node;
}

/**
 * Sets one scalar of an entry in the tier that supplies it, or removes it from every tier, marking each tier that
 * changes.
 */
function writeEntryScalar(
  registry: Registry,
  entry: RegistryEntry,
  key: string,
  value: string | undefined,
  anchors: readonly string[],
): void {
  if (value === undefined) {
    deleteEntryKey(registry, entry, key);
    return;
  }
  const tierName = resolveWriteTier(entry, [key]);
  if (writeScalar(selectNode(entry, tierName), key, value, anchors)) registry.tiers[tierName].isChanged = true;
}

/**
 * Sets a scalar key of a map, or deletes it when `value` is `undefined`, and reports whether the map changed. A missing
 * key is inserted after the first of `anchors` that the map contains, else appended.
 */
function writeScalar(node: YAMLMap, key: string, value: string | undefined, anchors: readonly string[]): boolean {
  if (value === undefined) return node.delete(key);
  if (node.has(key)) {
    if (node.get(key) === value) return false;
    node.set(key, value);
    return true;
  }
  node.set(key, value);
  const added = node.items.pop();
  if (added === undefined) return true;
  const anchor = anchors.find((name) => node.has(name));
  const anchorIndex = node.items.findIndex((pair) => readKey(pair.key) === anchor);
  node.items.splice(anchorIndex === -1 ? node.items.length : anchorIndex + 1, 0, added);
  return true;
}

// endregion | Helpers
