import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';

import type { SecretMetadata } from '../onepassword/secretMetadata.ts';

/**
 * Validates the metadata options of `set` and `capture`, returning the metadata that they name, or `undefined` when
 * none is given. An empty value, an expiry that is not a real `YYYY-MM-DD` date, and a renewal URL that is not an
 * absolute `http` or `https` URL are usage errors.
 */
export function parseMetadataFlags(flags: MetadataFlagValues): SecretMetadata | undefined {
  const metadata: { -readonly [Key in keyof SecretMetadata]: SecretMetadata[Key] } = {};

  if (flags.expires !== undefined) metadata.expiresOn = parseExpiryDate(requireValue('--expires', flags.expires));
  if (flags.issuer !== undefined) metadata.issuer = requireValue('--issuer', flags.issuer);
  if (flags.renewalUrl !== undefined) {
    metadata.renewalUrl = parseRenewalUrl(requireValue('--renewal-url', flags.renewalUrl));
  }
  if (flags.scope !== undefined) metadata.scope = requireValue('--scope', flags.scope);
  if (flags.username !== undefined) metadata.username = requireValue('--username', flags.username);
  if (flags.tokenLabel !== undefined) metadata.tokenLabel = parseTokenLabel('--token-label', flags.tokenLabel);

  return Object.keys(metadata).length === 0 ? undefined : metadata;
}

/**
 * Returns a token's label when it is not blank and does not contain a comma, which would split it in the
 * comma-separated `pending revocation` field.
 */
export function parseTokenLabel(option: string, value: string): string {
  requireValue(option, value);
  if (value.includes(',')) throw new UsageError(`${option} accepts a label without a comma, not "${value}".`);

  return value;
}

/** The options of `set` and `capture` that record metadata, which require the 1Password backend. */
export const METADATA_FLAGS = {
  expires: {
    type: 'string',
    description: 'Record the expiry date in the item (1password backend only)',
    valueHint: 'YYYY-MM-DD',
  },
  issuer: {
    type: 'string',
    description: 'Record the vendor that issued the secret (1password backend only)',
    valueHint: 'name',
  },
  renewalUrl: {
    type: 'string',
    description: 'Record the page on which the secret is renewed (1password backend only)',
    valueHint: 'url',
  },
  scope: {
    type: 'string',
    description: 'Record what the secret grants access to (1password backend only)',
    valueHint: 'text',
  },
  username: {
    type: 'string',
    description: "Record the item's username, such as a key's ID (1password backend only)",
    valueHint: 'value',
  },
} as const;

/** The parsed values of the metadata options. */
export interface MetadataFlagValues {
  readonly expires: string | undefined;
  readonly issuer: string | undefined;
  readonly renewalUrl: string | undefined;
  readonly scope: string | undefined;
  /** Set only by `set`, whose `--token-label` is not among the shared options. */
  readonly tokenLabel?: string | undefined;
  readonly username: string | undefined;
}

// region | Helpers

/** Returns the date when it is a real calendar date in `YYYY-MM-DD` form. */
function parseExpiryDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const [year, month, day] = match === null ? [] : match.slice(1).map(Number);
  const date = year === undefined ? undefined : new Date(Date.UTC(year, (month ?? 0) - 1, day));
  if (date === undefined || date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) {
    throw new UsageError(`--expires accepts a date as YYYY-MM-DD, such as 2027-01-15, not "${value}".`);
  }

  return value;
}

/** Returns the URL when it is an absolute `http` or `https` URL. */
function parseRenewalUrl(value: string): string {
  const protocol = URL.canParse(value) ? new URL(value).protocol : undefined;
  if (protocol !== 'http:' && protocol !== 'https:') {
    throw new UsageError(`--renewal-url accepts an absolute http or https URL, not "${value}".`);
  }

  return value;
}

/** Returns the value of an option, refusing an empty one. */
function requireValue(option: string, value: string): string {
  if (value.trim() === '') {
    throw new UsageError(`${option} is empty. Edit the field in the 1Password app to clear it.`);
  }

  return value;
}

// endregion | Helpers
