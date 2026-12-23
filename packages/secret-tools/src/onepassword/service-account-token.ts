import type { SecretQuery, SecretStore } from '@williamthorsen/toolbelt.secrets/candidate';

/**
 * Names the source that would supply the service account's token: the environment variable when it is set to more
 * than whitespace, else the keychain when it holds the item. The keychain is probed for presence and not read, and it
 * is not opened when the variable supplies the token.
 */
export function findTokenSource(env: NodeJS.ProcessEnv, openKeychain: () => SecretStore): TokenSource | undefined {
  if (readVariable(env) !== undefined) return 'env';

  return openKeychain().hasSecret(TOKEN_QUERY) ? 'keychain' : undefined;
}

/** Returns the service account's token from the source that `findTokenSource` names, or `undefined` without one. */
export function resolveToken(env: NodeJS.ProcessEnv, openKeychain: () => SecretStore): string | undefined {
  return readVariable(env) ?? openKeychain().findSecret(TOKEN_QUERY);
}

/** The environment variable that supplies the token, which is the one that `op` itself reads. */
export const TOKEN_ENV_VARIABLE = 'OP_SERVICE_ACCOUNT_TOKEN';

/** The keychain item that holds the token. One service account serves the vault, so the account is empty. */
export const TOKEN_QUERY: SecretQuery = { service: 'thor-secret.1password.service-account-token' };

/** A source of the service account's token. */
export type TokenSource = 'env' | 'keychain';

// region | Helpers

/** Returns the token that the environment variable holds, or `undefined` when it is unset or blank. */
function readVariable(env: NodeJS.ProcessEnv): string | undefined {
  const value = env[TOKEN_ENV_VARIABLE];

  return value === undefined || value.trim() === '' ? undefined : value;
}

// endregion | Helpers
