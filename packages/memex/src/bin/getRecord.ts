import type { MemexRecord } from '../model/types.ts';
import { displayPath, openContainingStore, type UnopenableStore } from './openContainingStore.ts';
import { readRecordId } from './readRecordId.ts';

/** The outcome of `memex record view`: the record and its file as stored, or the id that the store does not contain. */
export type GetRecordResult =
  | NotFoundResult
  | UnopenableStore
  | {
      readonly kind: 'found';
      /** The record, with its path relative to the working directory. */
      readonly record: MemexRecord;
      readonly text: string;
    };

/** An id that the opened store does not contain, with the store's root relative to the working directory. */
export interface NotFoundResult {
  readonly kind: 'not-found';
  readonly store: string;
  readonly id: string;
}

/** Reads a record of the store that contains the working directory. */
export async function getRecord(options: { readonly cwd: string; readonly id: string }): Promise<GetRecordResult> {
  const id = readRecordId(options.id);
  const opened = await openContainingStore(options.cwd, 'run memex record view inside a store');
  if (opened.kind === 'unopenable') return opened;
  const record = opened.set.get(id);
  if (record === undefined) return { kind: 'not-found', store: opened.display, id };
  const text = await opened.store.files.readFile(record.path);
  return { kind: 'found', record: { ...record, path: displayPath(opened, record.path) }, text };
}
