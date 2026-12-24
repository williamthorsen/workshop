import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import {
  addPendingRevocation,
  parsePendingRevocation,
  removePendingRevocation,
} from '../onepassword/pendingRevocation.ts';
import type { SecretMetadata } from '../onepassword/secretMetadata.ts';
import { buildQuery } from './buildQuery.ts';
import { type MetadataFlagValues, parseMetadataFlags, parseTokenLabel } from './parseMetadataFlags.ts';
import { resolveStoreSelection, type SelectionFlagValues } from './resolveStoreSelection.ts';
import type { RunEffects } from './run.ts';

/**
 * Validates the options of a command that stores a secret, opens the store that they select, and returns a writer
 * over it. Every refusal that the options decide, such as metadata on the keychain backend, happens here, so that a
 * caller opens the writer before it reads a secret from anywhere. On the 1password backend, the writer's probe reads
 * the item's metadata and refuses a value that does not name its token's label when the item records one, so that a
 * recorded label always belongs to the current value. A write that names another label adds the recorded one to the
 * entries pending revocation and removes the label that it names from them, and `capture`'s probe refuses the
 * recorded label, since `capture` stores a new token.
 */
export function openSecretWriter(
  service: string,
  flags: SecretWriterFlagValues,
  effects: RunEffects,
  command: 'capture' | 'set',
): SecretWriter {
  const metadata = parseMetadataFlags(flags) ?? {};
  const label = flags.label === undefined ? undefined : parseTokenLabel('--label', flags.label);
  const selection = resolveStoreSelection(flags, effects.readUserConfig);
  const query = buildQuery(service, flags.account, selection);
  const secret = buildItemTitle(query);

  if (selection.backend !== '1password') {
    if (Object.keys(metadata).length > 0 || label !== undefined) {
      throw new UsageError(
        '--expires, --issuer, --label, --renewal-url, --scope, --token-label, and --username require the 1password backend. Select it with --backend 1password or in the config.',
      );
    }
    const store = effects.createStore(selection);

    return {
      probe: () => {
        store.hasSecret(query);
      },
      secret,
      write: (value) => store.setSecret(query, value),
    };
  }

  const store = effects.openOnePasswordStore(selection.vault);
  const newLabel = label ?? metadata.tokenLabel;
  let recorded: SecretMetadata = {};

  return {
    probe: () => {
      const read = store.readMetadata(query);
      recorded = read === 'missing' ? {} : read;
      const recordedLabel = recorded.tokenLabel;
      if (recordedLabel === undefined) return;

      if (newLabel === undefined) {
        throw new UsageError(
          command === 'capture'
            ? `"${secret}" records "${recordedLabel}" as its token's label; name the new token with --label <label>.`
            : `"${secret}" records "${recordedLabel}" as its token's label; name the token that holds the value with --token-label <label>, which is "${recordedLabel}" when the value is unchanged.`,
        );
      }
      if (label === recordedLabel) {
        throw new UsageError(
          `"${secret}" already records "${label}" as its token's label, and the issuer refuses a duplicate; name the new token with another --label.`,
        );
      }
    },
    secret,
    write: (value) => {
      const { pendingRevocation, tokenLabel: oldLabel } = recorded;
      const queued = newLabel !== undefined && oldLabel !== undefined && newLabel !== oldLabel;
      const restored = newLabel !== undefined && parsePendingRevocation(pendingRevocation).includes(newLabel);
      const kept = restored ? removePendingRevocation(pendingRevocation, newLabel) : pendingRevocation;
      store.setSecret(query, value, {
        ...metadata,
        ...(newLabel !== undefined && { tokenLabel: newLabel }),
        ...(queued
          ? { pendingRevocation: addPendingRevocation(kept, oldLabel) }
          : restored && { pendingRevocation: kept }),
      });
    },
  };
}

/** Stores one secret in the store that a command's options select. */
export interface SecretWriter {
  /**
   * Asks the store about the secret, which throws a `SecretStoreError` when the store cannot be reached and a
   * `UsageError` when the item records a label that the options do not account for.
   */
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
