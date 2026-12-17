import type { JiraRequest, TokenTransportOptions } from '@williamthorsen/toolbelt.atlassian/candidate';
import type { WritableSecretStore } from '@williamthorsen/toolbelt.secrets/candidate';

import type { RegistryListing } from './registry-effects.ts';

/** The effects deferred to the entry point, which keeps every subcommand free of I/O. */
export interface RunEffects {
  /** Builds the transport through which every Jira call is issued. */
  readonly createRequest: (options: TokenTransportOptions) => JiraRequest;
  readonly createStore: () => WritableSecretStore;
  readonly cwd: () => string;
  readonly env: Record<string, string | undefined>;
  readonly fetch: typeof globalThis.fetch;
  /** Finds the consuming repo's project spec by ascending from a directory, returning `undefined` if none is found. */
  readonly findSpecPath: (fromDir: string) => string | undefined;
  readonly homeDir: () => string;
  readonly isStdinTty: () => boolean;
  /** Lists the registered repos cloned on this machine, or the reason that they could not be listed. */
  readonly listRegisteredRepos: () => RegistryListing;
  /** Lists the branch checked out in each worktree of the repo containing a directory. */
  readonly listWorktreeBranches: (dir: string) => readonly string[];
  /** Reads the current time, in milliseconds since the epoch. */
  readonly now: () => number;
  /** Reads a token from the terminal, echoing nothing and asking twice. */
  readonly promptSecret: () => Promise<string>;
  /** Reads the root of the main worktree of the repo containing a directory, `undefined` outside one. */
  readonly readMainWorktreeRoot: (dir: string) => string | undefined;
  /** Reads the URL of the `origin` remote of the repo containing a directory, `undefined` outside one or without it. */
  readonly readOriginUrl: (dir: string) => string | undefined;
  readonly readStdin: () => Promise<string>;
  readonly readTextFile: (filePath: string) => string;
  /** Reads a text file, returning `undefined` when nothing exists at the path. */
  readonly readTextFileIfExists: (filePath: string) => string | undefined;
  readonly resolveVersion: () => string;
  readonly write: (text: string) => void;
  readonly writeError: (text: string) => void;
  /** Writes a text file atomically, creating its parent directory. */
  readonly writeTextFile: (filePath: string, text: string) => void;
}
