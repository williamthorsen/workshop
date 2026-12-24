import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import { addPendingRevocation } from '../onepassword/pendingRevocation.ts';
import type { SecretMetadata } from '../onepassword/secretMetadata.ts';
import { buildQuery } from './buildQuery.ts';
import { type MetadataFlagValues, parseMetadataFlags, parseTokenLabel } from './parseMetadataFlags.ts';
import { resolveStoreSelection, type SelectionFlagValues } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

/**
 * Validates the options of a command that stores a secret, opens the store that they select, and returns a writer
 * over it. Every refusal, such as metadata on the keychain backend, happens here, so that a caller opens the writer
 * before it reads a secret from anywhere. With a token's label, the writer's probe reads the label that the item
 * records, refusing the same label, and its write records the new label and adds the old one to the entries pending
 * revocation.
 */
export function openSecretWriter(service: string, flags: SecretWriterFlagValues, effects: RunEffects): SecretWriter {
  const metadata = parseMetadataFlags(flags);
  const label = flags.label === undefined ? undefined : parseTokenLabel('--label', flags.label);
  const selection = resolveStoreSelection(flags, effects.readUserConfig);
  const query = buildQuery(service, flags.account, selection);
  const secret = buildItemTitle(query);

  if (metadata === undefined && label === undefined) {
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

  if (label === undefined) {
    return {
      probe: () => {
        store.hasSecret(query);
      },
      secret,
      write: (value) => store.setSecret(query, value, metadata),
    };
  }

  let recorded: SecretMetadata = {};
  return {
    probe: () => {
      const stored = store.readSecret(query);
      recorded = stored === 'missing' ? {} : stored.metadata;
      if (recorded.tokenLabel === label) {
        throw new UsageError(
          `"${secret}" already records "${label}" as its token's label, and the issuer refuses a duplicate; name the new token with another --label.`,
        );
      }
    },
    secret,
    write: (value) => {
      const { pendingRevocation, tokenLabel: oldLabel } = recorded;
      store.setSecret(query, value, {
        ...metadata,
        tokenLabel: label,
        ...(oldLabel !== undefined && { pendingRevocation: addPendingRevocation(pendingRevocation, oldLabel) }),
      });
    },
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
  SelectionFlagValues & {
    readonly account: string | undefined;
    /** The label of the token that the write stores, which only `capture` takes. */
    readonly label?: string | undefined;
  };
