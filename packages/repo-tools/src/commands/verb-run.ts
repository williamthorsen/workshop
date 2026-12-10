import { type ReadoutData, serializeReadout } from '@williamthorsen/readout';
import type { Writer } from '@williamthorsen/toolbelt.cli/candidate';
import {
  describeInvalidOutputStyle,
  type OutputStyle,
  resolveOutputStyle,
} from '@williamthorsen/toolbelt.terminal/candidate';

import { readSessionsDir } from '../claude/claude-sessions.ts';
import type { LinkedWorktree } from '../git/git-clone.ts';
import type { GitHubOwnerLister, GitHubReader } from '../github/github-repo.ts';
import type { ReportLine } from '../move/settle-move.ts';
import { isTildePath, readHome } from '../portable/paths.ts';
import type { PortableSource } from '../portable-index/github-source.ts';
import type { IndexFetcher } from '../portable-index/index-fetcher.ts';
import {
  BASE_REGISTRY_PATH,
  LOCAL_REGISTRY_PATH,
  readRegistry,
  type Registry,
  type RegistryEntry,
  type TierName,
} from '../registry/registry.ts';

/**
 * Builds the state of a command's run, resolving each registry tier to its default when its flag is absent, or returns
 * the failure when the base's default needs a home directory that the environment lacks. Without a home directory, a
 * run without `--local-file` reads no local tier.
 */
export function buildVerbRun(
  context: RepoContext,
  files: { file: string | undefined; localFile: string | undefined },
  stdout: Writer,
  stderr: Writer,
): VerbRun | string {
  const home = readHome(context.env);
  if (files.file === undefined && home === '') {
    return `cannot find the default registry ~/${BASE_REGISTRY_PATH}: HOME is unset or empty; pass --file`;
  }
  return {
    adapters: context.adapters,
    cwd: context.cwd,
    env: context.env,
    file: files.file ?? `${home}/${BASE_REGISTRY_PATH}`,
    github: context.github,
    home,
    isFileExplicit: files.file !== undefined,
    isLocalFileExplicit: files.localFile !== undefined,
    isStdoutTty: context.isStdoutTty,
    listOwnerRepos: context.listOwnerRepos,
    localFile: files.localFile ?? (home === '' ? undefined : `${home}/${LOCAL_REGISTRY_PATH}`),
    now: context.now,
    portableSource: context.portableSource,
    sessionsDir: readSessionsDir(context.env, home),
    stderr: (line) => stderr.write(`${line}\n`),
    stdout: (line) => stdout.write(`${line}\n`),
  };
}

/**
 * The git and filesystem operations that the commands perform on a clone, injected so that unit tests supply their
 * own.
 */
export interface CloneAdapters {
  /** Runs `direnv allow` on a directory, returning `'absent'` when direnv is not installed, or the reason for a failure. */
  allowDirenv: (dir: string) => string | undefined;
  isDirectory: (dir: string) => boolean;
  isDirenvInstalled: () => boolean;
  /** Returns the names of a directory's entries, or the reason for a failure. */
  listDirectory: (dir: string) => string[] | string;
  listTrackedFiles: (cloneDir: string) => string[] | string;
  listWorktrees: (primary: string) => LinkedWorktree[] | string;
  /** Creates a directory and its missing ancestors, returning the reason for a failure. */
  makeDirectory: (dir: string) => string | undefined;
  /** Reports whether anything, a dangling symlink included, exists at a path. */
  pathExists: (target: string) => boolean;
  readCurrentBranch: (dir: string) => { branch: string | undefined } | { failure: string };
  /** Returns the id of the device that holds a path, or `undefined` when nothing exists at it. */
  readDeviceId: (target: string) => number | undefined;
  readFile: (file: string) => string;
  readOriginUrl: (cloneDir: string) => string | undefined;
  readCloneRoot: (dir: string) => string | undefined;
  /** Returns a path with every symlink in it resolved, or the path unchanged when nothing exists at it. */
  resolvePath: (target: string) => string;
  /** Removes an empty directory, returning the reason for a failure. */
  removeDirectory: (dir: string) => string | undefined;
  /** Removes a file, returning the reason for a failure. */
  removeFile: (file: string) => string | undefined;
  /** Renames a path, returning the reason for a failure. */
  renamePath: (from: string, to: string) => string | undefined;
  repairWorktrees: (primary: string, worktreePaths: readonly string[]) => string | undefined;
}

/**
 * Returns the failure for the first `~` path that a run without a home directory cannot expand, taking the entries'
 * paths and former paths in registry order and then `paths`, or `undefined` when the run can expand them all.
 */
export function findUnexpandablePath(
  run: VerbRun,
  entries: readonly RegistryEntry[],
  paths: readonly string[] = [],
): string | undefined {
  if (run.home !== '') return undefined;
  const unexpandable = [
    ...entries.flatMap((entry) => [...(entry.path === undefined ? [] : [entry.path]), ...entry.formerPaths]),
    ...paths,
  ].find((value) => isTildePath(value));
  return unexpandable === undefined ? undefined : `cannot expand ${unexpandable}: HOME is unset or empty`;
}

/** Returns the name under which an entry is reported: its name, else its path. */
export function formatEntryName(entry: RegistryEntry): string {
  return entry.name ?? entry.path ?? '(unnamed)';
}

/**
 * Returns the host and the `owner/name` path of a remote URL in scp-like SSH, `ssh://`, or HTTP(S) form, or
 * `undefined`. The host is lowercased and excludes any user and port; the path is the URL's last two segments.
 */
export function parseRemoteUrl(url: string): RemoteUrl | undefined {
  const match =
    /^(?:[a-z][a-z\d+.-]*:\/\/)?(?:[^@/]+@)?([^:/]+)(?::\d+)?[:/](?:.*\/)?([^/:]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(url);
  if (match?.[1] === undefined || match[2] === undefined || match[3] === undefined) return undefined;
  return { host: match[1].toLowerCase(), path: `${match[2]}/${match[3]}` };
}

/** The name under which the CLI reports usage and messages. */
export const PROG = 'thor-repo';

/** The parts of a remote URL that `add` reads. */
export interface RemoteUrl {
  host: string;
  path: string;
}

/** The environment in which the commands run. */
export interface RepoContext {
  adapters: CloneAdapters;
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
  github: GitHubReader;
  indexFetcher: IndexFetcher;
  isStdoutTty: () => boolean;
  listOwnerRepos: GitHubOwnerLister;
  now: () => Date;
  portableSource: PortableSource;
}

/**
 * Reads the run's registry, the local tier merged over the base. A tier file named by its flag must exist, except
 * `optionalTier`, which a write may create.
 */
export function readRunRegistry(
  run: Pick<VerbRun, 'file' | 'isFileExplicit' | 'isLocalFileExplicit' | 'localFile'>,
  optionalTier?: TierName,
): Registry | string {
  const local =
    run.localFile === undefined
      ? undefined
      : { file: run.localFile, isRequired: run.isLocalFileExplicit && optionalTier !== 'local' };
  return readRegistry({ file: run.file, isRequired: run.isFileExplicit && optionalTier !== 'base' }, local);
}

/** Reports a failure under the program's name and returns the failure status. */
export function reportFailure(run: Pick<VerbRun, 'stderr'>, message: string): number {
  run.stderr(`${PROG}: ${message}`);
  return 1;
}

/**
 * Returns the output style that `THOR_REPO_OUTPUT_STYLE` selects, else the one that stdout's being a terminal implies,
 * or reports an invalid value and returns `undefined`.
 */
export function resolveRunOutputStyle(run: Pick<VerbRun, 'env' | 'isStdoutTty' | 'stderr'>): OutputStyle | undefined {
  const { invalid, style } = resolveOutputStyle({
    argv: [],
    env: run.env,
    envVar: OUTPUT_STYLE_VARIABLE,
    isTty: run.isStdoutTty(),
  });
  if (invalid === undefined) return style;
  reportFailure(run, describeInvalidOutputStyle(invalid));
  return undefined;
}

/** The flag that names each tier's file. */
export const TIER_FLAGS: Readonly<Record<TierName, string>> = { base: '--file', local: '--local-file' };

/** The state shared by a command's run. */
export interface VerbRun {
  adapters: CloneAdapters;
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
  file: string;
  github: GitHubReader;
  /** The home directory, or `''` when `HOME` is unset or empty. */
  home: string;
  isFileExplicit: boolean;
  isLocalFileExplicit: boolean;
  isStdoutTty: () => boolean;
  listOwnerRepos: GitHubOwnerLister;
  /** The local tier's file, or `undefined` when its default cannot be located. */
  localFile: string | undefined;
  now: () => Date;
  portableSource: PortableSource;
  /** The directory that holds Claude Code's session directories, or `undefined` when it cannot be located. */
  sessionsDir: string | undefined;
  stderr: (line: string) => void;
  stdout: (line: string) => void;
}

/**
 * Writes a command's report: each stderr line, then each stdout line unless `isJson`, in which case stdout receives the
 * serialized result alone.
 */
export function writeReport(
  run: Pick<VerbRun, 'stderr' | 'stdout'>,
  lines: readonly ReportLine[],
  data: ReadoutData,
  isJson: boolean,
): void {
  for (const line of lines) {
    if (line.stream === 'stderr') run.stderr(line.text);
    else if (!isJson) run.stdout(line.text);
  }
  if (isJson) run.stdout(serializeReadout({ data, sensitive: [] }));
}

// region | Helpers
/** The environment variable that sets the output style (`auto`, `plain`, or `rich`) in place of detection. */
const OUTPUT_STYLE_VARIABLE = 'THOR_REPO_OUTPUT_STYLE';
// endregion | Helpers
