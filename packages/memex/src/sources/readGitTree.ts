import type { FileSource } from './file-source.ts';
import { runGit, splitNulSeparated } from './runGit.ts';

/** Reads a store's files from a commit of the repository at the given root. */
export function readGitTree(root: string, rev: string): FileSource {
  return {
    root,
    async listFiles() {
      return splitNulSeparated(await runGit(root, ['ls-tree', '-r', '-z', '--name-only', rev, '--', '.']));
    },
    async readFile(path) {
      return (await runGit(root, ['show', `${rev}:./${path}`])).toString('utf8');
    },
    async readBytes(path) {
      return new Uint8Array(await runGit(root, ['show', `${rev}:./${path}`]));
    },
  };
}
