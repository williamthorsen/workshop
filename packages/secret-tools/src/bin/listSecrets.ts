import { serializeReadout } from '@williamthorsen/readout';

import type { SecretRecord } from '../onepassword/createOnePasswordStore.ts';

/**
 * Builds the result of `list` from the vault's records: one entry per item, soonest expiry first, the secrets
 * without an expiry last, and ties in address order. With `expiringWithin`, keeps only the secrets that expire within
 * that many days of `today`, which includes the expired ones.
 */
export function buildSecretList(
  records: readonly SecretRecord[],
  today: Date,
  expiringWithin?: number,
): SecretListResult {
  const entries = records.map(({ metadata, title }): SecretListEntry => {
    const separator = title.indexOf(':');
    const expiresOn = metadata.expiresOn ?? null;

    return {
      address: title,
      service: separator === -1 ? title : title.slice(0, separator),
      account: separator === -1 ? null : title.slice(separator + 1),
      expiresOn,
      daysLeft: expiresOn === null ? null : countDaysBetween(today, expiresOn),
      issuer: metadata.issuer ?? null,
      renewalUrl: metadata.renewalUrl ?? null,
      scope: metadata.scope ?? null,
      consumers: [],
    };
  });
  const kept =
    expiringWithin === undefined
      ? entries
      : entries.filter(({ daysLeft }) => daysLeft !== null && daysLeft <= expiringWithin);

  return { secrets: kept.toSorted(compareEntries) };
}

/** Renders the result as JSON, for `list --json`. */
export function renderSecretListJson(result: SecretListResult): string {
  return `${serializeReadout({ data: result, sensitive: [] })}\n`;
}

/**
 * Renders the result as a table of each secret's address, expiry, and days left, or as one line that names the vault
 * and the window when nothing is listed.
 */
export function renderSecretListText(
  result: SecretListResult,
  { expiringWithin, vault }: { expiringWithin: number | undefined; vault: string },
): string {
  if (result.secrets.length === 0) {
    return expiringWithin === undefined
      ? `The vault "${vault}" does not hold any secrets.\n`
      : `No secret in the vault "${vault}" expires within ${expiringWithin} days.\n`;
  }

  const rows = [
    ['SECRET', 'EXPIRES', 'DAYS LEFT'],
    ...result.secrets.map(({ address, daysLeft, expiresOn }) => [
      address,
      expiresOn ?? EMPTY_CELL,
      daysLeft === null ? EMPTY_CELL : String(daysLeft),
    ]),
  ];
  const widths = [0, 1].map((column) => Math.max(...rows.map((row) => row[column]?.length ?? 0)));

  return rows
    .map(([address = '', expires = '', daysLeft = '']) =>
      [address.padEnd(widths[0] ?? 0), expires.padEnd(widths[1] ?? 0), daysLeft].join('  '),
    )
    .join('\n')
    .concat('\n');
}

/** One secret as `list` reports it. */
export interface SecretListEntry {
  /** The item's title, `<service>[:<account>]`. */
  readonly address: string;
  readonly service: string;
  readonly account: string | null;
  /** The expiry date, as `YYYY-MM-DD`. */
  readonly expiresOn: string | null;
  /** The calendar days from today to the expiry, negative once the secret has expired. */
  readonly daysLeft: number | null;
  readonly issuer: string | null;
  readonly renewalUrl: string | null;
  readonly scope: string | null;
  /** The places to which the value is copied, which a later version records; empty until then. */
  readonly consumers: readonly never[];
}

/** The result of `list`, which the text and JSON renderers read. */
export interface SecretListResult {
  readonly secrets: readonly SecretListEntry[];
}

// region | Helpers

/** What a table cell shows for a value that is not set. */
const EMPTY_CELL = '-';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** Orders entries by days left, the entries without an expiry last, then by address. */
function compareEntries(left: SecretListEntry, right: SecretListEntry): number {
  if (left.daysLeft !== right.daysLeft) {
    if (left.daysLeft === null) return 1;
    if (right.daysLeft === null) return -1;

    return left.daysLeft - right.daysLeft;
  }

  return left.address.localeCompare(right.address);
}

/** Counts the calendar days from the local date of `today` to a `YYYY-MM-DD` date. */
function countDaysBetween(today: Date, date: string): number {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  const from = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());

  return Math.round((Date.UTC(year, month - 1, day) - from) / MILLISECONDS_PER_DAY);
}

// endregion | Helpers
