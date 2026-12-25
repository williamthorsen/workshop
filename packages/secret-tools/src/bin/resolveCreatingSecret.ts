import type { SecretQuery } from '@williamthorsen/toolbelt.secrets/candidate';

import { buildItemTitle } from '../onepassword/buildItemTitle.ts';
import type { OnePasswordStore, StoredSecret } from '../onepassword/createOnePasswordStore.ts';
import { buildQuery } from './buildQuery.ts';
import type { StoreSelection } from './resolveStoreSelection.ts';

/** The secret whose token authenticates a request to the issuer, or the title of one that is not stored. */
export type CreatingSecret =
  | { readonly kind: 'found'; readonly secret: string; readonly stored: StoredSecret }
  | { readonly kind: 'missing'; readonly secret: string };

/** Parses `<service>[:<account>]` into the query that names a stored secret. */
export function parseSecretAddress(address: string, selection: StoreSelection): SecretQuery {
  const colon = address.indexOf(':');

  return colon === -1
    ? buildQuery(address, undefined, selection)
    : buildQuery(address.slice(0, colon), address.slice(colon + 1), selection);
}

/**
 * Resolves the secret whose token authenticates a request to the issuer on behalf of `stored`: the one that `--with`
 * names, the one that the item records as `rotated with`, or the secret itself. A creating secret that is not stored
 * is returned by its title alone, for each caller to word its own stop.
 */
export function resolveCreatingSecret({
  query,
  selection,
  store,
  stored,
  withQuery,
}: {
  readonly query: SecretQuery;
  readonly selection: StoreSelection;
  readonly store: OnePasswordStore;
  readonly stored: StoredSecret;
  readonly withQuery: SecretQuery | undefined;
}): CreatingSecret {
  const { rotatedWith } = stored.metadata;
  const creatingQuery = withQuery ?? (rotatedWith === undefined ? query : parseSecretAddress(rotatedWith, selection));
  const secret = buildItemTitle(creatingQuery);
  const creating = secret === buildItemTitle(query) ? stored : store.readSecret(creatingQuery);

  return creating === 'missing' ? { kind: 'missing', secret } : { kind: 'found', secret, stored: creating };
}
