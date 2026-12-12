import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { isMap, isSeq, type YAMLMap } from 'yaml';

import { readKey } from './parse-tier.ts';
import { type Registry, type RegistryEntry, TIER_NAMES, type TierName } from './registry.ts';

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

/** The fields of an entry that are derived from GitHub. */
export interface GitHubFields {
  runner: string | undefined;
  visibility: string | undefined;
}

/** Returns the tiers that a write has changed since the registry was read, base first. */
export function listChangedTiers(registry: Registry): TierName[] {
  return TIER_NAMES.filter((name) => registry.tiers[name].isChanged);
}

/** The fields of an entry that `appendEntry` writes. */
export interface NewEntry extends Partial<GitHubFields> {
  name: string;
  path: string;
  repo: string | undefined;
  stack: readonly string[];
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

/**
 * Returns the text of a tier, the base by default, with each flow list unpadded and each value kept on one line,
 * whatever its length.
 */
export function serializeRegistry(registry: Registry, tierName: TierName = 'base'): string {
  return registry.tiers[tierName].document.toString({ flowCollectionPadding: false, lineWidth: 0 });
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

/** The keys that `move` writes together. */
const MOVE_KEYS = ['formerPaths', 'path'];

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

/** Reports whether two lists hold the same strings in the same order. */
function isSameList(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

/** Moves a key of a map to the position after `anchor`, or leaves it last when the map lacks `anchor`. */
function moveKeyAfter(node: YAMLMap, key: string, anchor: string): void {
  const index = node.items.findIndex((pair) => readKey(pair.key) === key);
  const [moved] = index === -1 ? [] : node.items.splice(index, 1);
  if (moved === undefined) return;
  const anchorIndex = node.items.findIndex((pair) => readKey(pair.key) === anchor);
  node.items.splice(anchorIndex === -1 ? node.items.length : anchorIndex + 1, 0, moved);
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
