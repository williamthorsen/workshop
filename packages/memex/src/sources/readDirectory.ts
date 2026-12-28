import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import type { FileSource } from './file-source.ts';
import { runGit, splitNulSeparated } from './runGit.ts';

/**
 * Reads a store's files from a directory. The listing omits every file or folder whose name starts with a dot and,
 * inside a git work tree, every file that git ignores.
 */
export function readDirectory(root: string): FileSource {
  return {
    root,
    async listFiles() {
      const listed = (await isInsideWorkTree(root)) ? await listUnignoredFiles(root) : await listAllFiles(root);
      return listed.filter((file) => file.split('/').every((segment) => !segment.startsWith('.'))).toSorted();
    },
    async readFile(file) {
      return readFile(path.join(root, file), 'utf8');
    },
    async readBytes(file) {
      return new Uint8Array(await readFile(path.join(root, file)));
    },
  };
}

// region | Helpers

async function isInsideWorkTree(root: string): Promise<boolean> {
  try {
    return (await runGit(root, ['rev-parse', '--is-inside-work-tree'])).toString('utf8').trim() === 'true';
  } catch {
    return false;
  }
}

async function listAllFiles(root: string): Promise<string[]> {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(root, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));
}

async function listUnignoredFiles(root: string): Promise<string[]> {
  const output = await runGit(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '.']);
  // A tracked file that the working tree has deleted is still in the index.
  return [...new Set(splitNulSeparated(output))].filter((file) => existsSync(path.join(root, file)));
}

// endregion | Helpers
