/** Renders a revocation as one JSON document, with `null` for each value that the revocation did not reach. */
export function renderRevokeJson(report: RevokeReport): string {
  const document = {
    secret: report.secret,
    issuer: report.issuer,
    creatingSecret: report.creatingSecret,
    confirmed: report.confirmed,
    entries: report.entries,
    behindConsumers: report.behindConsumers,
    removed: report.removed,
    failure: report.failure,
  };

  return `${JSON.stringify(document, undefined, 2)}\n`;
}

/**
 * Renders a revocation as one line per pending token, one line per consumer that is behind, and a closing line: the
 * step at which it stopped, what the confirmed revocation did, or how to confirm one.
 */
export function renderRevokeText(report: RevokeReport): string {
  const lines = report.entries.map(describeEntry);
  for (const address of report.behindConsumers) {
    lines.push(`consumer ${address} is behind the current value; --confirm refuses until it is pushed`);
  }
  lines.push(describeClosing(report));

  return `${lines.join('\n')}\n`;
}

/** One token that the item records as pending revocation, as the issuer reports it. */
export interface RevokeEntry {
  /** The token's creation date, `YYYY-MM-DD`, or `null` when the issuer does not list it. */
  readonly createdOn: string | null;
  readonly expiresOn: string | null;
  readonly id: string;
  /** The date of the token's last use, or `null` when it was not used or the issuer does not list it. */
  readonly lastUsedOn: string | null;
  readonly name: string | null;
  /** `gone` when the issuer no longer lists the token, `revoked` once this run revoked it. */
  readonly status: 'gone' | 'pending' | 'revoked';
}

/** What a revocation found and did, as the renderers read it. A token's value is not part of it. */
export interface RevokeReport {
  /** The addresses of the consumers that were not last pushed the current value. */
  readonly behindConsumers: readonly string[];
  /** The token ID that `--confirm` named, or `null` for a listing. */
  readonly confirmed: string | null;
  /** The item's title of the secret whose token authenticated the requests to the issuer. */
  readonly creatingSecret: string;
  readonly entries: readonly RevokeEntry[];
  readonly failure: { readonly reason: string; readonly step: string } | null;
  readonly issuer: string;
  /** Whether the confirmed token was removed from the entries that the item records as pending revocation. */
  readonly removed: boolean;
  readonly secret: string;
}

// region | Helpers

/** Describes how the revocation ended. */
function describeClosing({ behindConsumers, confirmed, entries, failure, removed, secret }: RevokeReport): string {
  if (failure !== null) return `revocation stopped at ${failure.step}: ${failure.reason}`;
  if (confirmed === null) {
    return behindConsumers.length === 0
      ? 'nothing was revoked; revoke a token with --confirm <id>'
      : 'nothing was revoked; push the secret to every consumer before revoking a token with --confirm <id>';
  }

  const status = entries.find(({ id }) => id === confirmed)?.status;
  const done = status === 'revoked' ? `revoked token ${confirmed}` : `token ${confirmed} is no longer listed`;
  const recorded = removed
    ? `removed it from the tokens pending revocation on ${secret}`
    : `${secret} no longer recorded it as pending revocation`;

  return `${done}; ${recorded}`;
}

/** Describes one pending token. */
function describeEntry({ createdOn, expiresOn, id, lastUsedOn, name, status }: RevokeEntry): string {
  if (status === 'gone') return `token ${id}  no longer listed by the issuer`;

  const columns = [
    `token ${id}`,
    name ?? '',
    `created ${createdOn ?? 'unknown'}`,
    expiresOn === null ? 'no expiry' : `expires ${expiresOn}`,
    lastUsedOn === null ? 'never used' : `last used ${lastUsedOn}`,
  ];

  return `${columns.join('  ')}${status === 'revoked' ? '  revoked' : ''}`;
}

// endregion | Helpers
