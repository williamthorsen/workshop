import type { SecretQuery } from '@williamthorsen/toolbelt.secrets/candidate';

/**
 * Builds the title of the 1Password item that holds a secret: the service, followed by a colon and the account when
 * the query names one. An empty account is the omitted one, as it is in the keychain.
 */
export function buildItemTitle({ account, service }: SecretQuery): string {
  return account === undefined || account === '' ? service : `${service}:${account}`;
}
