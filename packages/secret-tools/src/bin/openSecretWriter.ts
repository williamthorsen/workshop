import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import { buildQuery } from './buildQuery.ts';
import { type MetadataFlagValues, parseMetadataFlags } from './parseMetadataFlags.ts';
import { resolveStoreSelection, type SelectionFlagValues } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

/**
 * Validates the options of a command that stores a secret, opens the store that they select, and returns a writer
 * over it. Every refusal, such as metadata on the keychain backend, happens here, so that a caller opens the writer
 * before it reads a secret from anywhere.
 */
export function openSecretWriter(service: string, flags: SecretWriterFlagValues, effects: RunEffects): SecretWriter {
  const metadata = parseMetadataFlags(flags);
  const selection = resolveStoreSelection(flags, effects.readUserConfig);
  const query = buildQuery(service, flags.account, selection);
  const secret = buildItemTitle(query);

  if (metadata === undefined) {
    const store = effects.createStore(selection);

    return {
      probe: () => {
        store.hasSecret(query);
      },
      secret,
      write: (value) => store.setSecret(query, value),
    };
  }

  if (selection.backend !== '1password') {
    throw new UsageError(
      '--expires, --issuer, --label, --renewal-url, --scope, and --token-label require the 1password backend. Select it with --backend 1password or in the config.',
    );
  }
  const store = effects.openOnePasswordStore(selection.vault);

  return {
    probe: () => {
      store.hasSecret(query);
    },
    secret,
    write: (value) => store.setSecret(query, value, metadata),
  };
}

/** Stores one secret in the store that a command's options select. */
export interface SecretWriter {
  /** Asks the store whether the secret exists, which throws when the store cannot be reached. */
  readonly probe: () => void;
  /** The item's title, `<service>[:<account>]`. */
  readonly secret: string;
  readonly write: (value: string) => void;
}

/** The parsed options from which a writer is opened. */
export type SecretWriterFlagValues = MetadataFlagValues &
  SelectionFlagValues & { readonly account: string | undefined };
