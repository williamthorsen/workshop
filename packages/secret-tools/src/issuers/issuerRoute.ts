import type { SecretMetadata } from '../onepassword/secretMetadata.ts';

/** A value and the username that accompanies it, such as a key's secret and the key's ID. */
export interface Credential {
  readonly username?: string;
  readonly value: string;
}

/**
 * An issuer whose API creates, proves, deletes, and revokes a secret's values without a person. Its types are plain
 * data, so that a route defined outside this package satisfies the interface structurally.
 */
export interface IssuerRoute {
  /** The wording of the `--with` hint for a failure that a better creating secret would fix. */
  readonly creatingSecretHint?: string;
  /** The issuer's name, which a secret's `issuer` metadata names. */
  readonly name: string;
  /** Creates the successor of the stored value, and may run `plan` first. */
  create(context: RouteContext): Promise<RouteResult<Successor>>;
  /** Deletes a successor that a failed store or proof leaves unused, which no consumer has received. */
  deleteSuccessor(successor: Successor, context: RouteContext): Promise<RouteResult<undefined>>;
  /** Describes each entry that the item records as pending revocation, as the issuer reports it. */
  describePending(entries: readonly string[], context: RouteContext): Promise<RouteResult<PendingEntry[]>>;
  /** Makes every read and check that precedes a creation, without writing anything. */
  plan(context: RouteContext): Promise<RouteResult<{ readonly pendingEntry: string }>>;
  /**
   * Proves that a value works, after it is stored and before a rotation pushes it; a resume proves the stored value,
   * which some consumers may already have received.
   */
  prove?(credential: Credential, context: RouteContext): Promise<RouteResult<undefined>>;
  /**
   * Revokes one entry pending revocation, returning `gone` for one that the issuer no longer lists. It refuses the
   * entry that holds the stored value.
   */
  revoke(entry: string, context: RouteContext): Promise<RouteResult<'gone' | 'revoked'>>;
}

/** One entry pending revocation as the issuer reports it, with `null` for what the issuer does not list. */
export interface PendingEntry {
  /** The value's creation date, `YYYY-MM-DD`, or `null` when the issuer does not list it. */
  readonly createdOn: string | null;
  readonly expiresOn: string | null;
  readonly id: string;
  /** The date of the value's last use, or `null` when it was not used or the issuer does not list it. */
  readonly lastUsedOn: string | null;
  readonly name: string | null;
  /** `gone` when the issuer no longer lists the value. */
  readonly status: 'gone' | 'pending';
}

/** What a route's step receives. */
export interface RouteContext {
  /** The value of the secret that authenticates requests to the issuer. */
  readonly creatingValue: string;
  readonly effects: { readonly now: () => Date; readonly sleep: (ms: number) => Promise<void> };
  /** The item's title. */
  readonly secret: string;
  readonly stored: { readonly metadata: SecretMetadata; readonly value: string };
}

/** The step at which a route stopped, why, and whether the issuer refused or could not be used. */
export interface RouteFailure {
  /**
   * `backend` when the issuer could not be reached, could not serve the request, or did not accept the creating
   * secret, which exits 3; `failed` for any other stop, such as a refusal or an unexpected answer, which exits 1.
   */
  readonly kind: 'backend' | 'failed';
  /** Whether a creating secret named with `--with` would avoid the failure. */
  readonly needsCreatingSecret?: boolean;
  readonly reason: string;
  readonly step: string;
}

/** The outcome of one step of a route. */
export type RouteResult<Data> =
  { readonly data: Data; readonly ok: true } | { readonly failure: RouteFailure; readonly ok: false };

/** A successor that a route created. */
export interface Successor {
  /** The expiry date, `YYYY-MM-DD`, or `undefined` for a value that does not expire. */
  readonly expiresOn?: string;
  /** The issuer's ID of the successor, which `deleteSuccessor` deletes. */
  readonly id: string;
  /** The entry that the item records as pending revocation: the issuer's ID of the value that it replaces. */
  readonly pendingEntry: string;
  readonly username?: string;
  readonly value: string;
}
