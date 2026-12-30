import type { SecretQuery, WritableSecretStore } from '@williamthorsen/toolbelt.secrets/candidate';

/** Creates an empty in-memory secret store, keyed by service and account, as the keychain matches them. */
export function createMemorySecretStore(): WritableSecretStore {
  const secrets = new Map<string, string>();

  return {
    deleteSecret: (query) => secrets.delete(keyOf(query)),
    findSecret: (query) => secrets.get(keyOf(query)),
    hasSecret: (query) => secrets.has(keyOf(query)),
    setSecret: (query, secret) => {
      secrets.set(keyOf(query), secret);
    },
  };
}

// region | Helpers

/** Returns the map key of a query, treating an omitted account as the empty one. */
function keyOf(query: SecretQuery): string {
  return JSON.stringify([query.service, query.account ?? '']);
}

// endregion | Helpers
