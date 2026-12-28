import type { NewRecord, WriteResult } from '../model/types.ts';
import { readDirectory } from '../sources/readDirectory.ts';
import { createDirectoryContext } from './write-context.ts';
import { writeNewRecord } from './writeNewRecord.ts';

/**
 * Creates a record in the store at the given directory without opening the store: It reads `store.yaml`, the schemas,
 * the file listing, and only the records that the new record names. A reference that is not in this store is reported
 * as a warning, because the other stores are not open.
 */
export async function createRecord(root: string, input: NewRecord): Promise<WriteResult> {
  return writeNewRecord(await createDirectoryContext(readDirectory(root)), input);
}
