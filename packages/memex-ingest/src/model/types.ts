import type { DecisionFailureKind } from '@williamthorsen/decision-tools';
import type { JsonSchema, MemexRecord } from '@williamthorsen/memex';

/** An item that a source yields. Its text names the item's attachments and excludes their content. */
export interface Item {
  readonly source: string;
  /** Unique within the source. */
  readonly id: string;
  /** Unique within the source, such as a thread id. */
  readonly group: string;
  /** An RFC 3339 date-time with an offset. */
  readonly time: string;
  /** When the item's subject happened, when that differs from `time`. */
  readonly occurredAt?: string;
  readonly sender: string;
  readonly labels: readonly string[];
  readonly text: string;
}

/** The new items of one run that share a source and a group id, oldest first. */
export interface Group {
  readonly source: string;
  readonly id: string;
  readonly items: readonly Item[];
}

/** What a source returns for one read. */
export interface SourceRead {
  readonly status: 'complete' | 'incomplete' | 'unreadable';
  readonly items: readonly Item[];
  /** The cursor to record after a complete read; absent keeps the previous one, and `null` clears it. */
  readonly cursor?: string | null;
  /**
   * Whether the items are exactly those that the source added since the entry's cursor, in whatever order their times
   * fall. The run then treats an item as new unless the watermark lists its id, whatever its time.
   */
  readonly exact?: boolean;
  readonly error?: string;
}

/** A place from which a run reads items. A `read` that throws is treated as an unreadable read. */
export interface Source {
  readonly id: string;
  /**
   * Reads the source's items. `start` is the watermark that the run filters the items with: the entry's, or one at
   * the configured start when the source does not have an entry.
   */
  read(entry: SourceState | undefined, start: Watermark): Promise<SourceRead>;
}

/**
 * An action that a judge returns, resting on the items that it names. A value `{ "evidence-of": "<item id>" }`
 * anywhere in `fields` stands for a reference to that item's evidence record, which the run creates when needed.
 */
export type Action = CreateAction | ProposeAction | UpdateAction;

/** Creates a record whose `fields` include its `record-type` and, for a type that declares kinds, its `kind`. */
export interface CreateAction {
  readonly action: 'create';
  readonly items: readonly string[];
  readonly fields: Readonly<Record<string, unknown>>;
  readonly body?: string;
}

/** Reports a record that the run does not write, such as an entity for an unknown sender. */
export interface ProposeAction {
  readonly action: 'propose';
  readonly items: readonly string[];
  readonly summary: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly body?: string;
}

/** Sets the named fields, or the body, of a record that the context supplied. */
export interface UpdateAction {
  readonly action: 'update';
  readonly items: readonly string[];
  readonly id: string;
  readonly fields?: Readonly<Record<string, unknown>>;
  readonly body?: string;
}

/** Decides what a group of new items means. */
export interface Judge {
  judge(request: JudgeRequest): Promise<readonly Action[]>;
}

/** Scores, before the judge, how likely a group is to lead to a new or changed record. */
export interface Triage {
  /** Returns the group's score, or why it could not be scored; it never rejects for a failure of its model. */
  triage(request: JudgeRequest): Promise<TriageVerdict>;
}

/** A group's triage score, the probability that it leads to a record, or the failure that left it unscored. */
export type TriageVerdict =
  | { readonly ok: true; readonly score: number }
  | { readonly ok: false; readonly kind: DecisionFailureKind; readonly message: string };

/** What a judge receives for one group. */
export interface JudgeRequest {
  readonly group: Group;
  /** The records that the run gathered for the group, in priority order. */
  readonly context: readonly MemexRecord[];
  readonly kinds: readonly WritableKind[];
}

/** A record type and kind that a run may write, with the actions that it may take on it. */
export interface WritableKind {
  readonly recordType: string;
  /** Absent for a type that does not declare kinds. */
  readonly kind?: string;
  readonly actions: readonly WritableAction[];
  /** Advice for the judge on when and how to write the kind. */
  readonly guidance?: string;
  /** The composed schema of the type and kind, as memex's `Store.schemaFor` returns it. */
  readonly schema: JsonSchema;
}

/** An action that a writable kind can allow. */
export type WritableAction = 'create' | 'update';

/** An item that a watermark covers by id because its time is not earlier than the watermark's. */
export interface WatermarkItem {
  readonly id: string;
  readonly time: string;
}

/** The items of a source that a run has handled: those earlier than `time`, and those listed. */
export interface Watermark {
  readonly time: string;
  readonly items: readonly WatermarkItem[];
}

/** What the state records for one source. */
export interface SourceState {
  readonly cursor: string | null;
  readonly watermark: Watermark;
  /** When the source was last read completely, or `null` when a run has not yet finished reading it. */
  readonly readAt: string | null;
}

/** The state of every source, by source id. */
export type IngestState = Readonly<Record<string, SourceState>>;
