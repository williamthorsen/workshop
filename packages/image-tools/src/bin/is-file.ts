import { statSync } from 'node:fs';

/** Reports whether `filePath` names a regular file, treating an unreadable path as not one. */
export function isFile(filePath: string): boolean {
  try {
    return statSync(filePath).isFile();
  } catch {
    return false;
  }
}
