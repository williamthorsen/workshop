import type { FileSource } from './file-source.ts';
import { runGit, splitNulSeparated } from './runGit.ts';

/** Reads a store's files from the git index of the repository at the given root. */
export function readGitIndex(root: string): FileSource {
  return {
    root,
    async listFiles() {
      return splitNulSeparated(await runGit(root, ['ls-files', '-z', '--cached', '--', '.']));
    },
    async readFile(path) {
      return (await runGit(root, ['show', `:./${path}`])).toString('utf8');
    },
    async readBytes(path) {
      return new Uint8Array(await runGit(root, ['show', `:./${path}`]));
    },
  };
}
