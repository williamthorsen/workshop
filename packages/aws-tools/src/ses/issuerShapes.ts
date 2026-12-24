/**
 * The shapes of secret-tools' issuer-route interface, which a route satisfies structurally because aws-tools does not
 * depend on secret-tools. secret-tools' typecheck of the route that it registers catches a drift between the two.
 */

/** A value and the username that accompanies it, such as a key's secret and the key's ID. */
export interface Credential {
  readonly username?: string;
  readonly value: string;
}

/** An issuer whose API creates, proves, deletes, and revokes a secret's values without a person. */
export interface IssuerRoute {
  readonly firstIssue: FirstIssueSteps;
  readonly name: string;
  create(context: RouteContext): Promise<RouteResult<Successor>>;
  deleteSuccessor(successor: Successor, context: RouteContext): Promise<RouteResult<undefined>>;
  describePending(entries: readonly string[], context: RouteContext): Promise<RouteResult<PendingEntry[]>>;
  plan(context: RouteContext): Promise<RouteResult<{ readonly pendingEntry: string }>>;
  prove(credential: Credential, context: RouteContext): Promise<RouteResult<undefined>>;
  revoke(entry: string, context: RouteContext): Promise<RouteResult<'gone' | 'revoked'>>;
}

/** The steps that create an item's first value, before the item exists. */
export interface FirstIssueSteps {
  issue(context: IssueContext): Promise<RouteResult<IssuedValue>>;
  plan(context: IssueContext): Promise<RouteResult<IssuePlan>>;
}

/** What a first-issue step receives: the new item's title, its settings, and the effects of time. */
export interface IssueContext {
  readonly effects: { readonly now: () => Date; readonly sleep: (ms: number) => Promise<void> };
  readonly secret: string;
  readonly settings: Readonly<Record<string, string>>;
}

/** A first value that a route created, with the entries that the new item records as pending revocation. */
export interface IssuedValue extends IssuePlan {
  readonly expiresOn?: string;
  readonly id: string;
  readonly username?: string;
  readonly value: string;
}

/** What a first issue would record: the issuer's IDs of the values that the first value is to replace. */
export interface IssuePlan {
  readonly pendingEntries: readonly string[];
}

/** One entry pending revocation as the issuer reports it, with `null` for what the issuer does not list. */
export interface PendingEntry {
  readonly createdOn: string | null;
  readonly expiresOn: string | null;
  readonly id: string;
  readonly lastUsedOn: string | null;
  readonly name: string | null;
  readonly status: 'gone' | 'pending';
}

/** What a route's step receives: the item's title, its stored value and metadata, and the effects of time. */
export interface RouteContext {
  readonly creatingValue: string;
  readonly effects: { readonly now: () => Date; readonly sleep: (ms: number) => Promise<void> };
  readonly secret: string;
  readonly stored: { readonly metadata: StoredMetadata; readonly value: string };
}

/** The step at which a route stopped, why, and whether the issuer could not be used (`backend`) or refused. */
export interface RouteFailure {
  readonly kind: 'backend' | 'failed';
  readonly reason: string;
  readonly step: string;
}

/** The outcome of one step of a route. */
export type RouteResult<Data> =
  { readonly data: Data; readonly ok: true } | { readonly failure: RouteFailure; readonly ok: false };

/** The part of a secret's recorded metadata that the SES route reads. */
export interface StoredMetadata {
  /** The comma-separated IDs of the values that a rotation replaced and that are not yet revoked. */
  readonly pendingRevocation?: string;
  readonly settings?: Readonly<Record<string, string>>;
  readonly username?: string;
}

/** A successor that a route created. */
export interface Successor {
  readonly expiresOn?: string;
  readonly id: string;
  readonly pendingEntry: string;
  readonly username?: string;
  readonly value: string;
}
