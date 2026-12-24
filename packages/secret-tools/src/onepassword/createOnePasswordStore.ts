import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';
import {
  type SecretQuery,
  SecretStoreError,
  UnstorableSecretError,
  type WritableSecretStore,
} from '@williamthorsen/toolbelt.secrets/candidate';

import type { ConsumerField } from '../consumers/parseConsumerAddress.ts';
import type { ConsumerPushOutcome } from '../consumers/pushToConsumer.ts';
import { buildItemTitle } from './buildItemTitle.ts';
import { describeOpFailure } from './describeOpFailure.ts';
import { parsePendingRevocation } from './pendingRevocation.ts';
import type { OpResult, RunOp } from './runOp.ts';
import {
  addConsumerField,
  type ConsumerState,
  type ConsumerValue,
  fingerprintValue,
  readConsumers,
  readConsumerStates,
  readConsumerValues,
  removeConsumerField,
  setPushRecord,
} from './secretConsumers.ts';
import { applySecretMetadata, clearSecretMetadata, readSecretMetadata, type SecretMetadata } from './secretMetadata.ts';
import { TOKEN_ENV_VARIABLE } from './service-account-token.ts';

/**
 * Creates a secret store over one 1Password vault, which it reaches by running `op` as a service account. A secret is
 * one API Credential item whose title `buildItemTitle` builds, whose `credential` field holds the value, and whose
 * other fields hold the metadata that `applySecretMetadata` writes and the consumers that `addConsumerField` writes.
 *
 * Every operation on one secret lists the vault and matches the title exactly, then acts on the item's ID, so that an
 * absent item and a duplicated title are told apart without reading `op`'s error text. A secret's value reaches `op`
 * on stdin and leaves it on stdout: An argument, an error message, or a thrown error never contains it.
 *
 * Every failure throws a `SecretStoreError`: a token that `resolveToken` does not supply, a title that two items
 * have, an `op` that exits non-zero, and output that cannot be read.
 */
export function createOnePasswordStore({ resolveToken, runOp, vault }: OnePasswordStoreOptions): OnePasswordStore {
  let cachedToken: string | undefined;

  /** Runs `op` as the service account, resolving the token on the first run. */
  function run(args: readonly string[], stdin?: string): OpResult {
    cachedToken ??= requireToken(resolveToken);

    return runOp(args, stdin === undefined ? { token: cachedToken } : { stdin, token: cachedToken });
  }

  /** Runs an `op` command that does not receive a secret's value, describing a failure by what `op` reported. */
  function runReporting(args: readonly string[]): string {
    const result = run(args);
    if (result.status !== 0) throw new SecretStoreError(`1Password: ${describeOpFailure(result)}`);

    return result.stdout;
  }

  /** Runs an `op` command that receives a secret's value on stdin. Its stderr may quote the value and is withheld. */
  function runWithValue(args: readonly string[], stdin: string): void {
    const { status } = run(args, stdin);
    if (status !== 0) {
      throw new SecretStoreError(
        `1Password: \`op\` exited ${status} without storing the secret. Its report is withheld, since it may contain the secret.`,
      );
    }
  }

  /** Returns the vault's item summaries, each with its ID and title. */
  function listItems(): Array<{ id: string; title: string }> {
    const listing = parseJson(runReporting(['item', 'list', '--vault', vault, '--format', 'json']));
    if (!Array.isArray(listing)) throw new SecretStoreError('1Password: `op item list` did not print a list.');

    return listing.map((item: unknown) => {
      if (!isRecord(item) || typeof item['id'] !== 'string') {
        throw new SecretStoreError('1Password: `op item list` printed an item without an ID.');
      }

      return { id: item['id'], title: typeof item['title'] === 'string' ? item['title'] : '' };
    });
  }

  /** Returns the ID of the one item that has the title, or `undefined` when the vault does not hold such an item. */
  function findItemId(query: SecretQuery): string | undefined {
    const title = buildItemTitle(query);
    const ids = listItems()
      .filter((item) => item.title === title)
      .map(({ id }) => id);
    if (ids.length > 1) {
      throw new SecretStoreError(
        `1Password: ${ids.length} items in the vault "${vault}" have the title "${title}". Rename or remove all but one.`,
      );
    }

    return ids[0];
  }

  /**
   * Reads an item, with its credential revealed when `reveal` is set. `op` prints a concealed value in its JSON
   * either way, so a caller that does not need the value discards it.
   */
  function readItem(id: string, { reveal }: { reveal: boolean }): Record<string, unknown> {
    const args = ['item', 'get', id, '--vault', vault, '--format', 'json'];
    const item = parseJson(runReporting(reveal ? [...args, '--reveal'] : args));
    if (!isRecord(item) || !Array.isArray(item['fields'])) {
      throw new SecretStoreError('1Password: `op item get` did not print an item with fields.');
    }

    return item;
  }

  /** Returns an item's credential value, or throws when the item does not have one. */
  function requireCredential(item: Record<string, unknown>, query: SecretQuery): string {
    const value = findCredentialField(item)?.['value'];
    if (typeof value !== 'string' || value === '') {
      throw new SecretStoreError(
        `1Password: The item "${buildItemTitle(query)}" in the vault "${vault}" does not have a credential.`,
      );
    }

    return value;
  }

  /**
   * Edits an existing item: reads it with its credential, refuses an item that is not an API Credential item, and
   * sends the whole edited item back, so that every field, section, and tag that the edit does not name survives it.
   * An edit that returns `undefined` changes nothing, and nothing is sent.
   */
  function editItem(
    id: string,
    query: SecretQuery,
    edit: (item: Record<string, unknown>) => Record<string, unknown> | undefined,
  ): 'edited' | 'unchanged' {
    const item = readItem(id, { reveal: true });
    if (findCredentialField(item) === undefined) {
      throw new SecretStoreError(
        `1Password: The item "${buildItemTitle(query)}" in the vault "${vault}" is not an API Credential item, so it was not changed.`,
      );
    }
    const edited = edit(item);
    if (edited === undefined) return 'unchanged';

    // The JSON contains the credential, so it reaches `op` on stdin.
    runWithValue(['item', 'edit', id, '--vault', vault, '--format', 'json'], JSON.stringify(edited));

    return 'edited';
  }

  return {
    addConsumer(query, address) {
      const id = findItemId(query);
      if (id === undefined) return 'missing';

      const outcome = editItem(id, query, (item) =>
        hasConsumer(item, address) ? undefined : addConsumerField(item, address),
      );

      return outcome === 'edited' ? 'added' : 'present';
    },

    deleteSecret(query) {
      const id = findItemId(query);
      if (id === undefined) return false;

      runReporting(['item', 'delete', id, '--vault', vault]);

      return true;
    },

    findSecret(query) {
      const id = findItemId(query);
      if (id === undefined) return undefined;

      return requireCredential(readItem(id, { reveal: true }), query);
    },

    hasSecret(query) {
      return findItemId(query) !== undefined;
    },

    listSecrets() {
      return listItems().map(({ id, title }) => {
        const item = readItem(id, { reveal: false });

        return {
          consumers: readConsumerStates(item, readFieldValues(item)),
          metadata: readSecretMetadata(item),
          title,
        };
      });
    },

    pushToConsumers(query, push) {
      const id = findItemId(query);
      if (id === undefined) return 'missing';

      const item = readItem(id, { reveal: true });
      const consumers = readConsumerValues(item, {
        ...readFieldValues(item),
        credential: requireCredential(item, query),
      });
      const outcomes = push(consumers);
      const pushed = outcomes.filter((outcome) => outcome.status === 'pushed');
      if (pushed.length === 0) return { outcomes, recordFailure: undefined };

      try {
        editItem(id, query, (current) => {
          let edited = current;
          for (const { address, pushedAt } of pushed) {
            const value = consumers.find((consumer) => consumer.address === address)?.value;
            if (value === undefined) continue;

            edited = setPushRecord(edited, address, { at: new Date(pushedAt), fingerprint: fingerprintValue(value) });
          }

          return edited;
        });
      } catch (error) {
        if (!(error instanceof SecretStoreError)) throw error;

        return { outcomes, recordFailure: describeError(error) };
      }

      return { outcomes, recordFailure: undefined };
    },

    readMetadata(query) {
      const id = findItemId(query);

      return id === undefined ? 'missing' : readSecretMetadata(readItem(id, { reveal: false }));
    },

    readSecret(query) {
      const id = findItemId(query);
      if (id === undefined) return 'missing';

      const item = readItem(id, { reveal: true });

      return {
        addresses: readConsumers(item).map(({ address }) => address),
        consumers: readConsumerStates(item, readFieldValues(item)),
        metadata: readSecretMetadata(item),
        value: requireCredential(item, query),
      };
    },

    removeConsumer(query, address) {
      const id = findItemId(query);
      if (id === undefined) return 'missing';

      const outcome = editItem(id, query, (item) =>
        hasConsumer(item, address) ? removeConsumerField(item, address) : undefined,
      );

      return outcome === 'edited' ? 'removed' : 'absent';
    },

    removePendingRevocation(query, entry) {
      const id = findItemId(query);
      if (id === undefined) return 'missing';

      const outcome = editItem(id, query, (item) => {
        const entries = parsePendingRevocation(readSecretMetadata(item).pendingRevocation);
        if (!entries.includes(entry)) return undefined;

        const remaining = entries.filter((existing) => existing !== entry);
        return remaining.length === 0
          ? clearSecretMetadata(item, 'pendingRevocation')
          : applySecretMetadata(item, { pendingRevocation: remaining.join(',') });
      });

      return outcome === 'edited' ? 'removed' : 'absent';
    },

    restoreSecret(query, previous) {
      const id = findItemId(query);
      if (id === undefined) return 'missing';

      editItem(id, query, (item) => {
        const fields = readFields(item).map((field) =>
          isRecord(field) && field['id'] === CREDENTIAL_FIELD_ID ? { ...field, value: previous.value } : field,
        );

        let restored: Record<string, unknown> = { ...item, fields };
        for (const key of ROTATION_METADATA_KEYS) {
          const value = previous.metadata[key];
          restored =
            value === undefined ? clearSecretMetadata(restored, key) : applySecretMetadata(restored, { [key]: value });
        }
        return restored;
      });
      return 'restored';
    },

    setSecret(query, secret, metadata = {}) {
      if (secret === '') throw new UnstorableSecretError('The secret is empty.');

      const id = findItemId(query);
      if (id === undefined) {
        const template = applySecretMetadata(buildItemTemplate(buildItemTitle(query), secret), metadata);
        runWithValue(['item', 'create', '--vault', vault, '--format', 'json', '-'], JSON.stringify(template));

        return;
      }

      editItem(id, query, (item) => {
        const fields = readFields(item).map((field) =>
          isRecord(field) && field['id'] === CREDENTIAL_FIELD_ID ? { ...field, value: secret } : field,
        );

        return applySecretMetadata({ ...item, fields }, metadata);
      });
    },
  };
}

/** A secret store over a 1Password vault, which also records and lists each secret's metadata and consumers. */
export interface OnePasswordStore extends WritableSecretStore {
  /**
   * Adds a consumer to a secret, returning `present` when the secret already has it, which keeps its push record,
   * and `missing` when the secret is not stored.
   */
  addConsumer(query: SecretQuery, address: string): 'added' | 'missing' | 'present';
  /** Returns each item in the vault with its metadata and consumers, never with its value. */
  listSecrets(): SecretRecord[];
  /**
   * Reads a secret's consumers, in the item's order, each with the value of the field that it receives, and passes
   * them to `push`, then records each pushed consumer's push with the fingerprint of its value in one edit. A failure
   * of that edit is returned as `recordFailure`, since the pushes that it would record already happened. Returns
   * `missing` when the secret is not stored.
   */
  pushToConsumers(
    query: SecretQuery,
    push: (consumers: readonly ConsumerValue[]) => readonly ConsumerPushOutcome[],
  ): 'missing' | PushResult;
  /** Reads a secret's metadata without revealing its value, returning `missing` when the secret is not stored. */
  readMetadata(query: SecretQuery): 'missing' | SecretMetadata;
  /**
   * Reads a secret's value with its metadata and its consumers' addresses, in the item's order, returning `missing`
   * when the secret is not stored.
   */
  readSecret(query: SecretQuery): 'missing' | StoredSecret;
  /**
   * Removes the consumer whose address is exactly `address`, returning `absent` when the secret does not have it and
   * `missing` when the secret is not stored.
   */
  removeConsumer(query: SecretQuery, address: string): 'absent' | 'missing' | 'removed';
  /**
   * Removes one entry from the entries that a secret records as pending revocation, editing no other field and
   * removing the field with its last entry. Returns `absent` when the entry is not pending and `missing` when the
   * secret is not stored.
   */
  removePendingRevocation(query: SecretQuery, entry: string): 'absent' | 'missing' | 'removed';
  /**
   * Restores a secret's value and the metadata that a rotation writes, in one edit, clearing each value that the
   * snapshot lacks and editing no other field. Returns `missing` when the secret is not stored.
   */
  restoreSecret(
    query: SecretQuery,
    previous: { readonly metadata: SecretMetadata; readonly value: string },
  ): 'missing' | 'restored';
  /** Stores a secret with the metadata that it is given, keeping every field of an existing item that it does not name. */
  setSecret(query: SecretQuery, secret: string, metadata?: SecretMetadata): void;
}

/** What a 1Password store needs. */
export interface OnePasswordStoreOptions {
  /** Returns the service account's token, or `undefined` without one. It runs once, at the first use of the store. */
  readonly resolveToken: () => string | undefined;
  readonly runOp: RunOp;
  /** The name or the ID of the vault that holds the secrets. */
  readonly vault: string;
}

/** What `pushToConsumers` did: each consumer's outcome, and why recording the pushes failed, if it did. */
export interface PushResult {
  readonly outcomes: readonly ConsumerPushOutcome[];
  readonly recordFailure: string | undefined;
}

/** One item of the vault, as `listSecrets` reports it. */
export interface SecretRecord {
  readonly consumers: readonly ConsumerState[];
  readonly metadata: SecretMetadata;
  readonly title: string;
}

/** A secret's value with what its item records about it. */
export interface StoredSecret {
  readonly addresses: readonly string[];
  readonly consumers: readonly ConsumerState[];
  readonly metadata: SecretMetadata;
  readonly value: string;
}

// region | Helpers

const CREDENTIAL_FIELD_ID = 'credential';

/** The metadata that a rotation writes, which a restore returns to its earlier values. */
const ROTATION_METADATA_KEYS = ['expiresOn', 'pendingRevocation', 'rotatedWith', 'username'] as const;

/** The fields of the API Credential category, as `op item template get "API Credential"` prints them. */
const TEMPLATE_FIELDS = [
  { id: 'notesPlain', type: 'STRING', purpose: 'NOTES', label: 'notesPlain' },
  { id: 'username', type: 'STRING', label: 'username' },
  { id: CREDENTIAL_FIELD_ID, type: 'CONCEALED', label: 'credential' },
  { id: 'type', type: 'MENU', label: 'type' },
  { id: 'filename', type: 'STRING', label: 'filename' },
  { id: 'validFrom', type: 'DATE', label: 'valid from' },
  { id: 'expires', type: 'DATE', label: 'expires' },
  { id: 'hostname', type: 'STRING', label: 'hostname' },
] as const;

/** Builds the JSON template of a new API Credential item, in the shape that `op item template get` prints. */
function buildItemTemplate(title: string, secret: string): Record<string, unknown> {
  return {
    title,
    category: 'API_CREDENTIAL',
    fields: TEMPLATE_FIELDS.map((field) => ({ ...field, value: field.id === CREDENTIAL_FIELD_ID ? secret : '' })),
  };
}

/** Returns the field that holds an API Credential item's value. */
function findCredentialField(item: Record<string, unknown>): Record<string, unknown> | undefined {
  return readFields(item).find(
    (field): field is Record<string, unknown> => isRecord(field) && field['id'] === CREDENTIAL_FIELD_ID,
  );
}

/** Returns whether an item has the consumer whose address is exactly `address`. */
function hasConsumer(item: Record<string, unknown>, address: string): boolean {
  return readConsumers(item).some((consumer) => consumer.address === address);
}

/** Parses what `op` printed under `--format json`. The output may hold a secret, so a failure does not quote it. */
function parseJson(stdout: string): unknown {
  try {
    return JSON.parse(stdout);
  } catch {
    throw new SecretStoreError('1Password: `op` printed output that is not JSON.');
  }
}

/** Returns an item's fields, or an empty list for an item without a list of them. */
function readFields(item: Record<string, unknown>): readonly unknown[] {
  const fields = item['fields'];

  return Array.isArray(fields) ? fields : [];
}

/** Returns the value of each field that a consumer can receive, `undefined` for an empty one. */
function readFieldValues(item: Record<string, unknown>): Record<ConsumerField, string | undefined> {
  const credential = findCredentialField(item)?.['value'];

  return {
    credential: typeof credential === 'string' && credential !== '' ? credential : undefined,
    username: readSecretMetadata(item).username,
  };
}

/** Returns the token, or throws when a source does not supply one. */
function requireToken(resolveToken: () => string | undefined): string {
  const token = resolveToken();
  if (token === undefined || token.trim() === '') {
    throw new SecretStoreError(
      `1Password: The service account's token was not found. Store it with \`thor-secret auth set\`, or set ${TOKEN_ENV_VARIABLE}.`,
    );
  }

  return token;
}

// endregion | Helpers
