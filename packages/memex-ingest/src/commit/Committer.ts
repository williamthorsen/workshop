/** What a run asks of the version control that holds a store; every path is relative to the store's root. */
export interface Committer {
  /** Reports whether the store's directory is inside a git work tree. */
  isWorkTree(): Promise<boolean>;
  /** Returns those of the paths that differ from HEAD in the index or the working tree, untracked files included. */
  changedPaths(paths: readonly string[]): Promise<string[]>;
  /** Commits exactly these paths, leaving any other staged change staged, and returns the commit's hash. */
  commit(paths: readonly string[], message: string): Promise<string>;
}
