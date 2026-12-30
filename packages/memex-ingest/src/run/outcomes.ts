/** A record that a run wrote, or that a dry run would have written. */
export interface WriteOutcome {
  readonly action: 'create' | 'update';
  readonly source: string;
  readonly group: string;
  /** The items on which the write rests. */
  readonly items: readonly string[];
  readonly id: string;
  readonly recordType: string;
  readonly kind?: string;
  /** The record's file, relative to the store's directory. */
  readonly path: string;
  /** Whether the record is the evidence record of an item. */
  readonly evidence: boolean;
}

/** A record that a run reports without writing it, proposed by the judge or by the run itself. */
export interface ProposalOutcome {
  readonly origin: 'judge' | 'run';
  readonly source: string;
  readonly group: string;
  readonly items: readonly string[];
  readonly summary: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly body?: string;
}

/** An action of the judge that the run did not write, with the reason. */
export interface RejectionOutcome {
  readonly action: 'create' | 'update';
  readonly source: string;
  readonly group: string;
  readonly items: readonly string[];
  readonly reason: string;
  /** The messages of memex's findings, when memex refused the write. */
  readonly findings?: readonly string[];
}
