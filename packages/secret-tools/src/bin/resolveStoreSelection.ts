import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { type Backend, BACKENDS, USER_CONFIG_PATH, type UserConfigResult } from '../config/readUserConfig.ts';

/**
 * Resolves the store on which a command acts: the backend that `--backend` names, else the one that the user config
 * names, which is the keychain when the config does not name one. A config that cannot be used, a 1Password backend
 * without a configured vault, and `--keychain` with the 1Password backend are usage errors.
 */
export function resolveStoreSelection(
  flags: SelectionFlagValues,
  readUserConfig: (configPath: string | undefined) => UserConfigResult,
): StoreSelection {
  const result = readUserConfig(flags.config);
  if (!result.ok) throw new UsageError(result.message);

  const backend = flags.backend ?? result.config.backend;
  if (backend === 'keychain') return { backend, keychain: flags.keychain };

  if (flags.keychain !== undefined) {
    throw new UsageError('--keychain names a keychain to act on, and the 1password backend acts on a vault.');
  }
  const { vault } = result.config;
  if (vault === undefined) {
    throw new UsageError(`The 1password backend requires 1password.vault, which ${result.path} does not set.`);
  }

  return { backend, vault };
}

/** The flags that select the store, which every subcommand that acts on a secret declares. */
export const SELECTION_FLAGS = {
  backend: {
    type: 'string',
    description: 'Backend to act on (default: the one that the config names, else keychain)',
    choices: BACKENDS,
    valueHint: BACKENDS.join('|'),
  },
  config: {
    type: 'path',
    description: `User config to read (default: ~/${USER_CONFIG_PATH})`,
    short: 'c',
    valueHint: 'path',
  },
  keychain: {
    type: 'string',
    description: 'Keychain to act on, rather than the default search list (keychain backend only)',
    short: 'k',
    valueHint: 'path',
  },
} as const;

/** The parsed values of the flags that select the store. */
export interface SelectionFlagValues {
  readonly backend: Backend | undefined;
  readonly config: string | undefined;
  readonly keychain: string | undefined;
}

/** The store on which a command acts, with what its backend needs to open it. */
export type StoreSelection =
  | { readonly backend: '1password'; readonly vault: string }
  | { readonly backend: 'keychain'; readonly keychain: string | undefined };
