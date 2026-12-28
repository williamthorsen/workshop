import type { Finding } from '../model/types.ts';
import type { LoadedStore } from '../store/LoadedStore.ts';

/** Reports each document whose `file` names an attachment that the store does not contain. */
export function checkFiles(store: LoadedStore): Finding[] {
  return store.entries
    .map(({ record }) => ({ record, file: record.fields['file'] }))
    .filter(
      (item): item is typeof item & { file: string } =>
        item.record.fields['record-type'] === 'document' &&
        typeof item.file === 'string' &&
        !store.listedFiles.has(item.file),
    )
    .map(({ record, file }) => ({
      code: 'missing-file',
      severity: 'error' as const,
      path: record.path,
      recordId: record.id,
      field: 'file',
      message: `The attachment ${file} does not exist.`,
    }));
}
