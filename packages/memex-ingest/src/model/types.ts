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

/** An action that a judge returns, resting on the items that it names. */
export interface Action {
  readonly action: 'create' | 'update' | 'propose';
  readonly items: readonly string[];
  readonly record: unknown;
}

/** Decides what a group of new items means. */
export interface Judge {
  judge(group: Group, context: readonly unknown[]): Promise<readonly Action[]>;
}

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
