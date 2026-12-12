import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

/**
 * Reads a text file, returning `undefined` when nothing exists at the path. Every other failure, such as a
 * directory at the path or a file that cannot be read, propagates.
 *
 * @internal
 */
export function readTextFileIfExists(filePath: string): string | undefined {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (isNodeError(error) && error.code === 'ENOENT') return undefined;

    throw error;
  }
}

/**
 * Writes a text file atomically, creating its parent directory: The text goes to a temporary file beside the
 * target, which is then renamed over it, so a reader never sees a partial write. The temporary file is removed when
 * the write or the rename fails.
 *
 * @internal
 */
export function writeTextFile(filePath: string, text: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });

  const temporaryPath = `${filePath}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, text, 'utf8');
    fs.renameSync(temporaryPath, filePath);
  } catch (error) {
    fs.rmSync(temporaryPath, { force: true });

    throw error;
  }
}

// region | Helpers

/** Reports whether an error is one that Node raised with a `code`. */
function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && 'code' in error;
}

// endregion | Helpers
