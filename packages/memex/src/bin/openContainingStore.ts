import fs from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';

import type { LoadedStore } from '../store/LoadedStore.ts';
import { openStores } from '../store/openStores.ts';
import type { StoreSet } from '../store/StoreSet.ts';
import { findContainingStore } from './findStore.ts';

/** A store that a command opened, with the paths through which the command displays its files. */
export interface OpenedStore {
  readonly kind: 'opened';
  readonly set: StoreSet;
  readonly store: LoadedStore;
  /** The real path of the working directory, against which every displayed path is relative. */
  readonly cwd: string;
  /** The store's root, relative to the working directory, or `.` when the two are the same. */
  readonly display: string;
}

/** The reason that a store's files could not be read as a store. */
export interface UnopenableStore {
  readonly kind: 'unopenable';
  readonly message: string;
}

/**
 * Opens the store that contains `start`, by default the working directory, as a set of its own. Throws a
 * `UsageError` that ends with `remedy` when no directory from `start` upward contains a store's manifest.
 */
export async function openContainingStore(
  cwd: string,
  remedy: string,
  start?: string,
): Promise<OpenedStore | UnopenableStore> {
  const realCwd = fs.realpathSync(cwd);
  const root = findContainingStore(start ?? realCwd, remedy);
  let set: StoreSet;
  try {
    set = await openStores([root]);
  } catch (error) {
    return { kind: 'unopenable', message: describeError(error) };
  }
  const [store] = set.loaded;
  if (store === undefined) throw new Error(`Opening the store at ${root} did not load it.`);
  return { kind: 'opened', set, store, cwd: realCwd, display: path.relative(realCwd, root) || '.' };
}

/** Returns a file of an opened store, relative to the working directory. */
export function displayPath(opened: OpenedStore, file: string): string {
  return path.relative(opened.cwd, path.join(opened.store.root, file));
}
