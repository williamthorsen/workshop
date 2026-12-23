import { isRecord } from '@williamthorsen/toolbelt.objects';
import {
  type SecretQuery,
  SecretStoreError,
  UnstorableSecretError,
  type WritableSecretStore,
} from '@williamthorsen/toolbelt.secrets/candidate';

import { buildItemTitle } from './buildItemTitle.ts';
import { describeOpFailure } from './describeOpFailure.ts';
import type { OpResult, RunOp } from './runOp.ts';
import { TOKEN_ENV_VARIABLE } from './service-account-token.ts';

/**
 * Creates a secret store over one 1Password vault, which it reaches by running `op` as a service account. A secret is
 * one API Credential item whose title `buildItemTitle` builds and whose `credential` field holds the value.
 *
 * Every operation lists the vault and matches the title exactly, then acts on the item's ID, so that an absent item
 * and a duplicated title are told apart without reading `op`'s error text. A secret's value reaches `op` on stdin
 * and leaves it on stdout: An argument, an error message, or a thrown error never contains it.
 *
 * Every failure throws a `SecretStoreError`: a token that `resolveToken` does not supply, a title that two items
 * have, an `op` that exits non-zero, and output that cannot be read.
 */
export function createOnePasswordStore({ resolveToken, runOp, vault }: OnePasswordStoreOptions): WritableSecretStore {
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

  /** Returns the ID of the one item that has the title, or `undefined` when the vault does not hold such an item. */
  function findItemId(query: SecretQuery): string | undefined {
    const title = buildItemTitle(query);
    const listing = parseJson(runReporting(['item', 'list', '--vault', vault, '--format', 'json']));
    if (!Array.isArray(listing)) throw new SecretStoreError('1Password: `op item list` did not print a list.');

    const ids: string[] = [];
    for (const item of listing) {
      if (!isRecord(item) || item['title'] !== title) continue;
      if (typeof item['id'] !== 'string')
        throw new SecretStoreError('1Password: `op item list` printed an item without an ID.');
      ids.push(item['id']);
    }
    if (ids.length > 1) {
      throw new SecretStoreError(
        `1Password: ${ids.length} items in the vault "${vault}" have the title "${title}". Rename or remove all but one.`,
      );
    }

    return ids[0];
  }

  /** Reads an item with its credential revealed. */
  function readItem(id: string): Record<string, unknown> {
    const item = parseJson(runReporting(['item', 'get', id, '--vault', vault, '--format', 'json', '--reveal']));
    if (!isRecord(item) || !Array.isArray(item['fields'])) {
      throw new SecretStoreError('1Password: `op item get` did not print an item with fields.');
    }

    return item;
  }

  return {
    deleteSecret(query) {
      const id = findItemId(query);
      if (id === undefined) return false;

      runReporting(['item', 'delete', id, '--vault', vault]);

      return true;
    },

    findSecret(query) {
      const id = findItemId(query);
      if (id === undefined) return undefined;

      const credential = findCredentialField(readItem(id));
      const value = credential?.['value'];
      if (typeof value !== 'string' || value === '') {
        throw new SecretStoreError(
          `1Password: The item "${buildItemTitle(query)}" in the vault "${vault}" does not have a credential.`,
        );
      }

      return value;
    },

    hasSecret(query) {
      return findItemId(query) !== undefined;
    },

    setSecret(query, secret) {
      if (secret === '') throw new UnstorableSecretError('The secret is empty.');

      const id = findItemId(query);
      if (id === undefined) {
        const template = buildItemTemplate(buildItemTitle(query), secret);
        runWithValue(['item', 'create', '--vault', vault, '--format', 'json', '-'], JSON.stringify(template));

        return;
      }

      const item = readItem(id);
      if (findCredentialField(item) === undefined) {
        throw new SecretStoreError(
          `1Password: The item "${buildItemTitle(query)}" in the vault "${vault}" is not an API Credential item, so it was not changed.`,
        );
      }
      // Send the whole item back, so that every field, section, and tag that this edit does not name survives it.
      const fields = readFields(item).map((field) =>
        isRecord(field) && field['id'] === CREDENTIAL_FIELD_ID ? { ...field, value: secret } : field,
      );
      runWithValue(['item', 'edit', id, '--vault', vault, '--format', 'json'], JSON.stringify({ ...item, fields }));
    },
  };
}

/** What a 1Password store needs. */
export interface OnePasswordStoreOptions {
  /** Returns the service account's token, or `undefined` without one. It runs once, at the first use of the store. */
  readonly resolveToken: () => string | undefined;
  readonly runOp: RunOp;
  /** The name or the ID of the vault that holds the secrets. */
  readonly vault: string;
}

// region | Helpers

const CREDENTIAL_FIELD_ID = 'credential';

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
