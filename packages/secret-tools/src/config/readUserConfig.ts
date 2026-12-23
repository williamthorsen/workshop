import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';
import { parse } from 'yaml';

/** A store of secrets that `thor-secret` can act on. */
export type Backend = (typeof BACKENDS)[number];

/** Every backend, as the config and `--backend` name it. */
export const BACKENDS = ['1password', 'keychain'] as const;

/** The days before a secret's expiry from which the expiry check warns, when the config does not set them. */
export const DEFAULT_LEAD_DAYS = 14;

/**
 * Reads the user config, which is `~/.config/thor-secret/config.yaml` unless `configPath` names another file. A
 * missing default file, an empty file, and a file without `backend` select the keychain, and a file without
 * `expiry-check.lead-days` takes the default lead time. A named file must exist.
 */
export function readUserConfig({ configPath, homeDir }: UserConfigInput): UserConfigResult {
  const resolvedPath = configPath === undefined ? path.join(homeDir, USER_CONFIG_PATH) : path.resolve(configPath);

  function fail(problem: string): { ok: false; message: string } {
    return { ok: false, message: `${resolvedPath}: ${problem}` };
  }

  if (!existsSync(resolvedPath)) {
    return configPath === undefined
      ? { ok: true, config: { backend: 'keychain', leadDays: DEFAULT_LEAD_DAYS, vault: undefined }, path: resolvedPath }
      : fail('not found');
  }

  let parsed: unknown;
  try {
    parsed = parse(readFileSync(resolvedPath, 'utf8'));
  } catch (error) {
    return fail(`cannot be read as YAML (${describeError(error)})`);
  }

  const document = parsed ?? {};
  if (!isRecord(document)) return fail('must be a mapping');

  const unknownKey = findUnknownKey(document, ['1password', 'backend', 'expiry-check']);
  if (unknownKey !== undefined) {
    return fail(`unknown key "${unknownKey}"; the keys are 1password, backend, and expiry-check`);
  }

  const rawBackend = document['backend'] ?? 'keychain';
  const backend = BACKENDS.find((candidate) => candidate === rawBackend);
  if (backend === undefined) return fail(`backend must be ${BACKEND_CHOICES}`);

  const vault = readVault(document['1password']);
  if (!vault.ok) return fail(vault.problem);
  if (backend === '1password' && vault.value === undefined) {
    return fail('backend is 1password, which requires 1password.vault');
  }

  const leadDays = readLeadDays(document['expiry-check']);
  if (!leadDays.ok) return fail(leadDays.problem);

  return { ok: true, config: { backend, leadDays: leadDays.value, vault: vault.value }, path: resolvedPath };
}

/** The user config file, relative to the home directory. */
export const USER_CONFIG_PATH = '.config/thor-secret/config.yaml';

/** The user config, with the default backend applied. */
export interface UserConfig {
  readonly backend: Backend;
  /** The days before a secret's expiry from which the expiry check warns. */
  readonly leadDays: number;
  /** The 1Password vault that holds the secrets, which the 1Password backend requires. */
  readonly vault: string | undefined;
}

/** What reading the user config takes from its caller. */
export interface UserConfigInput {
  /** The file to read in place of the default one. A relative path is resolved against the working directory. */
  readonly configPath: string | undefined;
  readonly homeDir: string;
}

/** The user config with the absolute path of its file, or what is wrong with the file, in a message that names it. */
export type UserConfigResult = { ok: true; config: UserConfig; path: string } | { ok: false; message: string };

// region | Helpers

const BACKEND_CHOICES = BACKENDS.join(' or ');

/** Returns the first key of `record` that `known` does not list. */
function findUnknownKey(record: Record<string, unknown>, known: readonly string[]): string | undefined {
  return Object.keys(record).find((key) => !known.includes(key));
}

/** Reads `expiry-check.lead-days` from the `expiry-check` section, which may be absent or empty. */
function readLeadDays(section: unknown): { ok: true; value: number } | { ok: false; problem: string } {
  if (section === undefined || section === null) return { ok: true, value: DEFAULT_LEAD_DAYS };
  if (!isRecord(section)) return { ok: false, problem: 'expiry-check must be a mapping' };

  const unknownKey = findUnknownKey(section, ['lead-days']);
  if (unknownKey !== undefined) {
    return { ok: false, problem: `unknown key "expiry-check.${unknownKey}"; the key is lead-days` };
  }

  const leadDays = section['lead-days'];
  if (leadDays === undefined || leadDays === null) return { ok: true, value: DEFAULT_LEAD_DAYS };
  if (typeof leadDays !== 'number' || !Number.isSafeInteger(leadDays) || leadDays < 1) {
    return { ok: false, problem: 'expiry-check.lead-days must be a whole number of days, 1 or more' };
  }

  return { ok: true, value: leadDays };
}

/** Reads `1password.vault` from the `1password` section, which may be absent or empty. */
function readVault(section: unknown): { ok: true; value: string | undefined } | { ok: false; problem: string } {
  if (section === undefined || section === null) return { ok: true, value: undefined };
  if (!isRecord(section)) return { ok: false, problem: '1password must be a mapping' };

  const unknownKey = findUnknownKey(section, ['vault']);
  if (unknownKey !== undefined)
    return { ok: false, problem: `unknown key "1password.${unknownKey}"; the key is vault` };

  const vault = section['vault'];
  if (vault === undefined || vault === null) return { ok: true, value: undefined };
  if (typeof vault !== 'string' || vault === '') {
    return { ok: false, problem: '1password.vault must be a non-empty string' };
  }

  return { ok: true, value: vault };
}

// endregion | Helpers
