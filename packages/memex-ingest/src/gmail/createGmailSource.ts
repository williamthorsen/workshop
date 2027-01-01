import { describeError } from '@williamthorsen/toolbelt.errors';

import type { Item, Source, SourceRead, SourceState, Watermark } from '../model/types.ts';
import { createGmailClient, type GmailClient, type GmailFetch, type GmailIdPage } from './createGmailClient.ts';
import { GmailApiError } from './GmailApiError.ts';
import { GmailCredentialError } from './GmailCredentialError.ts';
import { readMessageText } from './readMessageText.ts';

/** What a Gmail source needs: its source id, an access token for the mailbox, and optionally the `fetch` to use. */
export interface GmailSourceOptions {
  readonly id: string;
  /** Returns a current OAuth access token with the `gmail.readonly` scope for the mailbox. */
  readonly getAccessToken: () => Promise<string>;
  readonly fetch?: GmailFetch;
}

/**
 * Creates a source that reads one Gmail mailbox. Its cursor is a Gmail history id: With one, an exact read collects
 * the messages added since it, whatever their dates; without one, or when Gmail reports it expired, a read lists the
 * messages since the start watermark, and the run's watermark drops those already ingested. A read never yields a
 * draft, spam, or trash.
 */
export function createGmailSource(options: GmailSourceOptions): Source {
  const client = createGmailClient({ getAccessToken: options.getAccessToken, fetch: options.fetch ?? fetch });
  return { id: options.id, read: (entry, start) => readMailbox(client, options.id, entry, start) };
}

// region | Helpers

/** The message fetches that run at once, within Gmail's per-user quota. */
const CONCURRENCY = 10;

/** The margin by which a listing starts before the watermark, since Gmail's search date can differ from receipt. */
const LISTING_MARGIN_SECONDS = 86_400;

/** The 403 reasons by which Gmail refuses a request for a quota: its per-minute rate limits, or the daily limit. */
const QUOTA_REASONS = new Set(['dailyLimitExceeded', 'rateLimitExceeded', 'userRateLimitExceeded']);

/** The system labels of messages that a read never yields. */
const SKIPPED_LABELS = new Set(['DRAFT', 'SPAM', 'TRASH']);

/** Collects every id of a paged listing, following the page tokens. */
async function collectIds(listPage: (pageToken?: string) => Promise<GmailIdPage>): Promise<string[]> {
  const ids: string[] = [];
  let pageToken: string | undefined;
  do {
    const page = await listPage(pageToken);
    ids.push(...page.messageIds);
    pageToken = page.nextPageToken;
  } while (pageToken !== undefined);
  return ids;
}

/**
 * Collects the ids of the messages added since the cursor, which are exact, or else those listed since the start
 * watermark, which the run filters by time.
 */
async function collectNewIds(
  client: GmailClient,
  cursor: string | null,
  start: Watermark,
): Promise<{ ids: string[]; exact: boolean }> {
  if (cursor !== null) {
    try {
      return { ids: await collectIds((pageToken) => client.listHistory(cursor, pageToken)), exact: true };
    } catch (error) {
      if (!(error instanceof GmailApiError && error.status === 404)) throw error;
    }
  }
  const after = Math.floor(Date.parse(start.time) / 1000) - LISTING_MARGIN_SECONDS;
  return { ids: await collectIds((pageToken) => client.listMessages(`after:${after}`, pageToken)), exact: false };
}

/** Fetches one message and maps it to an item, or returns `undefined` for one that is deleted or skipped. */
async function fetchItem(
  client: GmailClient,
  sourceId: string,
  id: string,
  labelNames: ReadonlyMap<string, string>,
): Promise<Item | undefined> {
  let message;
  try {
    message = await client.getRawMessage(id);
  } catch (error) {
    if (error instanceof GmailApiError && error.status === 404) return undefined;
    throw error;
  }
  if (message.labelIds.some((label) => SKIPPED_LABELS.has(label))) return undefined;
  const { from, text } = await readMessageText(message.raw);
  return {
    source: sourceId,
    id: message.id,
    group: message.threadId,
    time: new Date(message.internalDate).toISOString(),
    sender: from,
    labels: message.labelIds.map((label) => labelNames.get(label) ?? label),
    text,
  };
}

/** Fetches the messages and maps each to an item, stopping at the first failure and keeping what it fetched. */
async function fetchItems(
  client: GmailClient,
  sourceId: string,
  ids: readonly string[],
  labelNames: ReadonlyMap<string, string>,
): Promise<{ items: Item[]; error?: unknown }> {
  const items: Item[] = [];
  let failure: { error: unknown } | undefined;
  let next = 0;

  /** Fetches messages one at a time until none remain or a fetch has failed. */
  async function work(): Promise<void> {
    while (failure === undefined && next < ids.length) {
      const id = ids[next++];
      if (id === undefined) return;
      try {
        const item = await fetchItem(client, sourceId, id, labelNames);
        if (item !== undefined) items.push(item);
      } catch (error) {
        failure ??= { error };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, ids.length) }, work));
  return failure === undefined ? { items } : { items, error: failure.error };
}

/** Reports whether an error is Gmail refusing the access token, or a credential that cannot mint one. */
function isAuthorizationFailure(error: unknown): boolean {
  if (error instanceof GmailCredentialError) return true;
  return error instanceof GmailApiError && (error.status === 401 || error.status === 403) && !isQuotaRefusal(error);
}

/** Reports whether an error is Gmail refusing a request for a quota: a 429, or a 403 whose reason names a quota. */
function isQuotaRefusal(error: unknown): boolean {
  if (!(error instanceof GmailApiError)) return false;
  if (error.status === 429) return true;
  return error.status === 403 && error.reason !== undefined && QUOTA_REASONS.has(error.reason);
}

/** Reads the mailbox once, reporting a failure through the read's status rather than by throwing. */
async function readMailbox(
  client: GmailClient,
  sourceId: string,
  entry: SourceState | undefined,
  start: Watermark,
): Promise<SourceRead> {
  let historyId: string;
  let labelNames: Map<string, string>;
  try {
    ({ historyId } = await client.getProfile());
    labelNames = new Map((await client.listLabels()).map((label) => [label.id, label.name]));
  } catch (error) {
    return { status: isQuotaRefusal(error) ? 'incomplete' : 'unreadable', items: [], error: describeError(error) };
  }

  let ids: string[];
  let exact: boolean;
  try {
    const collected = await collectNewIds(client, entry?.cursor ?? null, start);
    ids = [...new Set(collected.ids)];
    exact = collected.exact;
  } catch (error) {
    return {
      status: isAuthorizationFailure(error) ? 'unreadable' : 'incomplete',
      items: [],
      error: describeError(error),
    };
  }

  const { items, error } = await fetchItems(client, sourceId, ids, labelNames);
  if (error === undefined) return { status: 'complete', items, cursor: historyId, ...(exact && { exact }) };
  if (isAuthorizationFailure(error)) return { status: 'unreadable', items: [], error: describeError(error) };
  return { status: 'incomplete', items, error: describeError(error) };
}

// endregion | Helpers
