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
  const entries = records.map(({ consumers, metadata, title }): SecretListEntry => {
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
      tokenLabel: metadata.tokenLabel ?? null,
      consumers: consumers
        .map(({ address, behind, pushedAt }) => ({ address, pushedAt, behind }))
        .toSorted((left, right) => left.address.localeCompare(right.address)),
    };
  });
  const kept =
    expiringWithin === undefined
      ? entries
      : entries.filter(({ daysLeft }) => daysLeft !== null && daysLeft <= expiringWithin);

  return { secrets: kept.toSorted(compareEntries) };
}

/** A consumer of a secret as `list` reports it. */
export interface ListedConsumer {
  /** The consumer's address, as its field's label records it. */
  readonly address: string;
  /** The time of the last push, as `YYYY-MM-DDTHH:MM:SSZ`, or `null` when the consumer was never pushed. */
  readonly pushedAt: string | null;
  /** Whether the consumer was never pushed, or was last pushed a value other than the current one. */
  readonly behind: boolean;
}

/** Renders the result as JSON, for `list --json`. */
export function renderSecretListJson(result: SecretListResult): string {
  return `${serializeReadout({ data: result, sensitive: [] })}\n`;
}

/**
 * Renders the result as a table of each secret's address, expiry, and days left, with a line under a secret's row
 * for each of its consumers, or as one line that names the vault and the window when nothing is listed.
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
  const consumers = result.secrets.flatMap((secret) => secret.consumers);
  const consumerWidths = {
    address: Math.max(0, ...consumers.map(({ address }) => address.length)),
    pushedAt: Math.max(0, ...consumers.map(({ pushedAt }) => (pushedAt ?? NEVER_PUSHED).length)),
  };
  const [header = '', ...secretRows] = rows.map(([address = '', expires = '', daysLeft = '']) =>
    [address.padEnd(widths[0] ?? 0), expires.padEnd(widths[1] ?? 0), daysLeft].join('  '),
  );

  return [
    header,
    ...result.secrets.flatMap(({ consumers: secretConsumers }, index) => [
      secretRows[index] ?? '',
      ...secretConsumers.map((consumer) => renderConsumerLine(consumer, consumerWidths)),
    ]),
  ]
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
  readonly tokenLabel: string | null;
  /** The places to which the value is copied, in address order. */
  readonly consumers: readonly ListedConsumer[];
}

/** The result of `list`, which the text and JSON renderers read. */
export interface SecretListResult {
  readonly secrets: readonly SecretListEntry[];
}

// region | Helpers

/** What a table cell shows for a value that is not set. */
const EMPTY_CELL = '-';

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

/** What a consumer line shows in place of the time of a push that never happened. */
const NEVER_PUSHED = 'never';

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

/** Renders a consumer's line, indented under its secret, with its address and time padded to the widest. */
function renderConsumerLine(
  { address, behind, pushedAt }: ListedConsumer,
  widths: { address: number; pushedAt: number },
): string {
  const columns = [address.padEnd(widths.address), (pushedAt ?? NEVER_PUSHED).padEnd(widths.pushedAt)];

  return `  ${[...columns, behind ? 'behind' : ''].join('  ')}`.trimEnd();
}

// endregion | Helpers
