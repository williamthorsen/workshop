import fs from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';
import { parse } from 'yaml';

import { expandTilde, formatDisplayPath, isTildePath } from '../portable/paths.ts';

/**
 * Resolves the index to read from `--index`, else `THOR_REPO_PORTABLE_INDEX`, else the `portableIndex` key of the
 * config file that `--config` names or of `~/.config/thor-repo/config.yaml`, or returns the failure and its exit status.
 */
export function resolveIndexSource(input: SourceInput): ResolvedSource | SourceFailure {
  if (input.indexFlag !== undefined) return resolveSetting(input, input.indexFlag, '--index', input.cwd, 2);

  const variable = input.env[INDEX_VARIABLE];
  if (variable !== undefined && variable !== '') return resolveSetting(input, variable, INDEX_VARIABLE, input.cwd, 1);

  const config = readConfig(input);
  if ('message' in config) return config;
  if (config.setting === undefined) {
    return {
      message: `no index is configured: pass --index, set ${INDEX_VARIABLE}, or set portableIndex in ${config.label}`,
      status: 1,
    };
  }
  const origin = `portableIndex in ${config.label}`;
  if (typeof config.setting === 'string') {
    return resolveSetting(input, config.setting, origin, path.dirname(config.file), 1);
  }
  return { origin, source: { file: config.setting, kind: 'github' } };
}

/** Formats a source as it is written in a setting: `owner/name:ref:path`, or the local path in its `~` form. */
export function formatSource(source: IndexSource, home: string): string {
  return source.kind === 'github'
    ? `${source.file.repo}:${source.file.ref}:${source.file.path}`
    : formatDisplayPath(source.path, home);
}

/** A file in a GitHub repository at a ref. */
export interface GitHubFile {
  path: string;
  ref: string;
  /** The repository in `owner/name` form. */
  repo: string;
}

/** The environment variable that names the index in place of the config file. */
export const INDEX_VARIABLE = 'THOR_REPO_PORTABLE_INDEX';

/** Where the index is: a file in a GitHub repository, or an absolute local path. */
export type IndexSource = { file: GitHubFile; kind: 'github' } | { kind: 'local'; path: string };

/** A resolved source, with the setting from which it came. */
export interface ResolvedSource {
  /** The setting that named the source, such as `--index`. */
  origin: string;
  source: IndexSource;
}

/** The settings and the environment from which the source resolves. */
export interface SourceInput {
  configFlag: string | undefined;
  cwd: string;
  env: Readonly<Record<string, string | undefined>>;
  /** The home directory, or `''` when `HOME` is unset or empty. */
  home: string;
  indexFlag: string | undefined;
}

/** Why the source cannot be resolved, and the exit status: 2 for a bad command line, 1 for a bad environment. */
export interface SourceFailure {
  message: string;
  status: 1 | 2;
}

// region | Helpers

/** The config file's location under the home directory. */
const CONFIG_PATH = '.config/thor-repo/config.yaml';

/** Matches the `owner/name:ref:path` form of a GitHub source. */
const GITHUB_SOURCE = /^([\w.-]+\/[\w.-]+):([^:]+):(.+)$/;

/** The config file that was read, with its `portableIndex` value. */
interface ConfigSetting {
  file: string;
  label: string;
  setting: GitHubFile | string | undefined;
}

/** Parses a source string: the `owner/name:ref:path` form, unless it starts as a path does, else a local path. */
function parseSourceString(value: string): { file: GitHubFile; kind: 'github' } | { kind: 'local'; path: string } {
  const match = /^[/.~]/.test(value) ? null : GITHUB_SOURCE.exec(value);
  if (match?.[1] !== undefined && match[2] !== undefined && match[3] !== undefined) {
    return { file: { path: match[3], ref: match[2], repo: match[1] }, kind: 'github' };
  }
  return { kind: 'local', path: value };
}

/** Reads the `portableIndex` value of an explicit `--config` file, or of the default one when it exists. */
function readConfig(input: SourceInput): ConfigSetting | SourceFailure {
  if (input.configFlag === undefined && input.home === '') {
    return {
      message: `no index is configured, and HOME is unset, so ~/${CONFIG_PATH} cannot be read: pass --index or set ${INDEX_VARIABLE}`,
      status: 1,
    };
  }
  if (input.configFlag !== undefined && isTildePath(input.configFlag) && input.home === '') {
    return { message: `cannot expand --config ${input.configFlag}: HOME is unset or empty`, status: 2 };
  }
  const file =
    input.configFlag === undefined
      ? path.join(input.home, CONFIG_PATH)
      : path.resolve(input.cwd, expandTilde(input.configFlag, input.home));
  const label = formatDisplayPath(file, input.home);

  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (error) {
    const isMissing = isRecord(error) && error['code'] === 'ENOENT';
    if (isMissing && input.configFlag === undefined) return { file, label, setting: undefined };
    if (isMissing) return { message: `--config ${input.configFlag}: file not found`, status: 2 };
    return { message: `cannot read ${label}: ${describeError(error)}`, status: 1 };
  }

  return readPortableIndexSetting(text, file, label);
}

/** Reads the `portableIndex` value from a config file's text: a source string, a mapping, or `undefined` when absent. */
function readPortableIndexSetting(text: string, file: string, label: string): ConfigSetting | SourceFailure {
  let document: unknown;
  try {
    document = parse(text);
  } catch (error) {
    return { message: `cannot parse ${label}: ${describeError(error)}`, status: 1 };
  }
  if (document === null || document === undefined) return { file, label, setting: undefined };
  if (!isRecord(document)) return { message: `${label} is not a mapping`, status: 1 };

  const value = document['portableIndex'];
  if (value === undefined || value === null) return { file, label, setting: undefined };
  if (typeof value === 'string' && value !== '') return { file, label, setting: value };
  if (isRecord(value)) {
    const { path: filePath, ref, repo } = value;
    if (typeof repo === 'string' && typeof ref === 'string' && typeof filePath === 'string') {
      return { file, label, setting: { path: filePath, ref, repo } };
    }
  }
  return {
    message: `portableIndex in ${label} is neither a source string nor a mapping of repo, ref, and path`,
    status: 1,
  };
}

/** Resolves a source string, making a local path absolute against `baseDir` after expanding a leading `~`. */
function resolveSetting(
  input: SourceInput,
  value: string,
  origin: string,
  baseDir: string,
  status: 1 | 2,
): ResolvedSource | SourceFailure {
  const parsed = parseSourceString(value);
  if (parsed.kind === 'github') return { origin, source: parsed };
  if (isTildePath(value) && input.home === '') {
    return { message: `cannot expand ${value} from ${origin}: HOME is unset or empty`, status };
  }
  return { origin, source: { kind: 'local', path: path.resolve(baseDir, expandTilde(value, input.home)) } };
}

// endregion | Helpers
