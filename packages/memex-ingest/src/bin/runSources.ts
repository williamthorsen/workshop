import path from 'node:path';

import { AnthropicError } from '@anthropic-ai/sdk';
import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { isMissingPathError } from '@williamthorsen/toolbelt.errors/candidate';

import { IngestCommitError } from '../commit/IngestCommitError.ts';
import { CONFIG_PATH, type IngestConfig, IngestConfigError, readIngestConfig } from '../config/readIngestConfig.ts';
import { createFeedSources } from '../feed/createFeedSources.ts';
import { FeedError } from '../feed/parseFeed.ts';
import { createGmailSource } from '../gmail/createGmailSource.ts';
import { createGmailTokenProvider } from '../gmail/createGmailTokenProvider.ts';
import { StateLockHeldError } from '../lock/acquireStateLock.ts';
import type { Source } from '../model/types.ts';
import { type IngestReport, runIngest, type TriageOptions } from '../run/runIngest.ts';
import { IngestStateError } from '../state/readIngestState.ts';
import { compareCodePoints } from '../text/compareCodePoints.ts';
import { createDecisionTriage } from '../triage/createDecisionTriage.ts';
import { findIngestStore } from './findIngestStore.ts';
import type { RunEffects } from './run.ts';

/** The options of `memex-ingest run`. */
export interface RunSourcesOptions {
  /** A feed's path, relative to the working directory, or `-` for stdin, when the run reads a feed. */
  readonly feed: string | undefined;
  /** The one source to run, of the configured Gmail sources and the feed's, when the run is limited to it. */
  readonly source: string | undefined;
  /** Whether to write the records into a temporary copy of the store and leave the store and its state unchanged. */
  readonly dryRun: boolean;
  readonly effects: RunEffects;
}

/** What `memex-ingest run` did, or the anticipated failure that stopped it. */
export type RunSourcesResult = RunSourcesFailure | { readonly kind: 'report'; readonly report: IngestReport };

/** An anticipated failure that stopped `memex-ingest run`, which exits 1. */
export interface RunSourcesFailure {
  readonly kind: 'failed';
  readonly message: string;
}

/**
 * Runs the ingestion loop of the store that contains the working directory over the Gmail sources that its config
 * declares and the sources that a feed names, or over the one of them that `source` names, with the judge that
 * `createJudge` makes for the config's model, and with a triage through the client that `createDecisionClient` makes
 * when the config declares `triage`. Only a source that runs reaches the keychain or Google. Throws a
 * `UsageError` for an invocation that cannot run: outside a store, without a feed in a store that does not configure a
 * Gmail source, for a feed path that does not exist, for a feed that names a configured Gmail source, or for a source
 * that neither set contains. The config is read before the feed, so an invalid config never takes the state's lock,
 * and a given feed is read and validated even when `source` selects a Gmail source.
 */
export async function runSources(options: RunSourcesOptions): Promise<RunSourcesResult> {
  const { dryRun, effects, feed, source } = options;
  const storeDir = findIngestStore(effects.cwd(), 'run');
  let config;
  let judge;
  try {
    config = await readIngestConfig(storeDir);
    judge = effects.createJudge(config.judge.model);
  } catch (error) {
    if (isAnticipated(error)) return { kind: 'failed', message: error.message };
    throw error;
  }

  const gmail = createConfiguredGmailSources(config, effects);
  if (feed === undefined && gmail.length === 0) {
    throw new UsageError(
      `--feed is required when ${CONFIG_PATH} does not configure a Gmail source: give a feed path, or - for stdin`,
    );
  }

  let named: Source[] = [];
  if (feed !== undefined) {
    const text = await readFeed(feed, effects);
    if (typeof text !== 'string') return text;
    try {
      named = createFeedSources(text);
    } catch (error) {
      if (error instanceof FeedError) return { kind: 'failed', message: `${displayFeed(feed)}: ${error.message}` };
      throw error;
    }
    const gmailIds = new Set(gmail.map((candidate) => candidate.id));
    const conflict = named.find((candidate) => gmailIds.has(candidate.id));
    if (conflict !== undefined) {
      throw new UsageError(
        `${displayFeed(feed)}: the feed names ${conflict.id}, which ${CONFIG_PATH} configures as a Gmail source`,
      );
    }
  }

  const available = [...gmail, ...named].toSorted((a, b) => compareCodePoints(a.id, b.id));
  const sources = source === undefined ? available : available.filter((candidate) => candidate.id === source);
  if (source !== undefined && sources.length === 0) throw new UsageError(describeUnknownSource(source, available));

  try {
    const triage = createConfiguredTriage(config, effects);
    const report = await runIngest({
      storeDir,
      sources,
      judge,
      dryRun,
      effects,
      ...(triage !== undefined && { triage }),
    });
    return { kind: 'report', report };
  } catch (error) {
    if (isAnticipated(error)) return { kind: 'failed', message: error.message };
    throw error;
  }
}

// region | Helpers

/**
 * Creates a source for each Gmail source that the config declares, with a token provider that reads the account's
 * credential from the keychain on the source's first request.
 */
function createConfiguredGmailSources(config: IngestConfig, effects: RunEffects): Source[] {
  return Object.entries(config.sources).flatMap(([id, entry]) => {
    if (entry.type !== 'gmail') return [];
    const getAccessToken = createGmailTokenProvider({
      account: entry.account,
      openStore: effects.createStore,
      fetch: effects.fetch,
      now: () => effects.now().getTime(),
    });
    return [createGmailSource({ id, getAccessToken, fetch: effects.fetch })];
  });
}

/** Creates the triage that the config declares, with the client of its endpoint, or `undefined` without one. */
function createConfiguredTriage(config: IngestConfig, effects: RunEffects): TriageOptions | undefined {
  if (config.triage === undefined) return undefined;
  const { endpoint, maxChars, model, threshold } = config.triage;
  return {
    triage: createDecisionTriage({ client: effects.createDecisionClient(endpoint), maxChars }),
    model,
    threshold,
  };
}

/** Describes a `--source` that neither the config's Gmail sources nor the feed contains, listing those that they do. */
function describeUnknownSource(source: string, available: readonly { readonly id: string }[]): string {
  const ids = available.map((candidate) => candidate.id);
  const listing = ids.length === 0 ? 'there are none' : `the sources are ${ids.join(', ')}`;
  return `--source ${source}: neither the feed nor ${CONFIG_PATH} has a source with this id; ${listing}`;
}

/** Names a feed in a message: its path, or stdin. */
function displayFeed(feed: string): string {
  return feed === '-' ? 'stdin' : feed;
}

/**
 * Reports whether an error is one that a run anticipates, which it reports without a stack. An error of the model's
 * API, such as a missing or rejected credential, is one.
 */
function isAnticipated(error: unknown): error is Error {
  return (
    error instanceof AnthropicError ||
    error instanceof IngestCommitError ||
    error instanceof IngestConfigError ||
    error instanceof IngestStateError ||
    error instanceof StateLockHeldError
  );
}

/**
 * Reads a feed from stdin for `-`, or from a path relative to the working directory. A path that does not exist is a
 * usage error, and a file that exists but cannot be read is a failure of the run.
 */
async function readFeed(feed: string, effects: RunEffects): Promise<string | RunSourcesFailure> {
  if (feed === '-') return effects.readStdin();
  try {
    return await effects.readFile(path.resolve(effects.cwd(), feed));
  } catch (error) {
    if (isMissingPathError(error)) throw new UsageError(`--feed ${feed}: file not found`);
    return { kind: 'failed', message: `${feed}: cannot be read: ${describeError(error)}` };
  }
}

// endregion | Helpers
