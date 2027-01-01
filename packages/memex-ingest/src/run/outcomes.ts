import type { DecisionFailureKind } from '@williamthorsen/decision-tools';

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

/** A group whose judgment returned output that is not a valid list of actions, which the run left unhandled. */
export interface JudgmentFailureOutcome {
  readonly source: string;
  readonly group: string;
  readonly items: readonly string[];
  /** What was wrong with the output. */
  readonly reason: string;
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

/** A commit that a run made: a group's records with the state, or the state alone. */
export interface CommitOutcome {
  readonly hash: string;
  /** The source and group whose records the commit holds; absent for a commit of the state alone. */
  readonly source?: string;
  readonly group?: string;
  /** The committed files, relative to the store's directory. */
  readonly paths: readonly string[];
}

/** A group whose files failed validation after its writes, which the run returned to their state before it. */
export interface RestorationOutcome {
  readonly source: string;
  readonly group: string;
  readonly items: readonly string[];
  /** The messages of memex's error findings on the group's files. */
  readonly findings: readonly string[];
}

/** A group that the triage scored below the threshold, which the run settled without judging it. */
export interface TriageSkipOutcome {
  readonly source: string;
  readonly group: string;
  readonly items: readonly string[];
  /** The probability of yes that the decision model gave. */
  readonly score: number;
}

/** A group that the triage could not score, which the run judged instead. */
export interface TriageFailureOutcome {
  readonly source: string;
  readonly group: string;
  readonly items: readonly string[];
  readonly kind: DecisionFailureKind;
  readonly message: string;
}
