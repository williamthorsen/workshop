/**
 * Supplies a store's files, which lets a caller validate something other than the working tree and lets a test pass a
 * fake.
 */
export interface FileSource {
  readonly root: string;
  /** Lists the store's files as paths relative to `root`, with `/` separators. */
  listFiles(): Promise<string[]>;
  readFile(path: string): Promise<string>;
  /** Reads a file that is not text, such as an attachment under `files/`. */
  readBytes(path: string): Promise<Uint8Array>;
}
