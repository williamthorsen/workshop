import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import type { SecretQuery } from '@williamthorsen/toolbelt.secrets/candidate';

import { SELECTION_FLAGS, type StoreSelection } from './resolveStoreSelection.ts';

/**
 * Names the item on which a command acts. An empty service is refused rather than passed to the backend, and so is
 * a service with a colon on the 1Password backend, whose item title would then name two addresses.
 */
export function buildQuery(service: string, account: string | undefined, selection: StoreSelection): SecretQuery {
  if (service === '') throw new UsageError('The service name is empty.');
  if (selection.backend === '1password' && service.includes(':')) {
    throw new UsageError(
      `The service name "${service}" contains a colon. On the 1password backend the item's title is <service>[:<account>], so the title would not identify one service and account.`,
    );
  }

  return { account, service };
}

/** The flags of every command that acts on one secret. */
export const SECRET_FLAGS = {
  account: {
    type: 'string',
    description: 'Account holding the secret (default: the empty account)',
    short: 'a',
    valueHint: 'name',
  },
  ...SELECTION_FLAGS,
} as const;

/** The operand that names a secret's service. */
export const SERVICE_OPERAND = { name: 'service', description: 'The service that names the secret' } as const;
