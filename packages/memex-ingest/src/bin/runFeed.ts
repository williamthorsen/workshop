import path from 'node:path';

import { AnthropicError } from '@anthropic-ai/sdk';
import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { isMissingPathError } from '@williamthorsen/toolbelt.errors/candidate';

import { IngestCommitError } from '../commit/IngestCommitError.ts';
import { IngestConfigError, readIngestConfig } from '../config/readIngestConfig.ts';
import { createFeedSources } from '../feed/createFeedSources.ts';
import { FeedError } from '../feed/parseFeed.ts';
import { StateLockHeldError } from '../lock/acquireStateLock.ts';
import { type IngestReport, runIngest } from '../run/runIngest.ts';
import { IngestStateError } from '../state/readIngestState.ts';
import { findIngestStore } from './findIngestStore.ts';
import type { RunEffects } from './run.ts';

/** The options of `memex-ingest run`. */
export interface RunFeedOptions {
  /** A feed's path, relative to the working directory, or `-` for stdin. */
  readonly feed: string | undefined;
  /** The one source to run, when the run is limited to it. */
  readonly source: string | undefined;
  /** Whether to write the records into a temporary copy of the store and leave the store and its state unchanged. */
  readonly dryRun: boolean;
  readonly effects: RunEffects;
}

/** What `memex-ingest run` did, or the anticipated failure that stopped it. */
export type RunFeedResult = RunFeedFailure | { readonly kind: 'report'; readonly report: IngestReport };

/** An anticipated failure that stopped `memex-ingest run`, which exits 1. */
export interface RunFeedFailure {
  readonly kind: 'failed';
  readonly message: string;
}

/**
 * Runs the ingestion loop of the store that contains the working directory over the sources that a feed names, or
 * over the one that `source` names, with the judge that `createJudge` makes for the config's model. Throws a
 * `UsageError` for an invocation that cannot run: without `--feed`, outside a store, for a feed path that does not
 * exist, or for a source that the feed does not name. The config is read before the feed, so an invalid config never
 * takes the state's lock.
 */
export async function runFeed(options: RunFeedOptions): Promise<RunFeedResult> {
  const { dryRun, effects, feed, source } = options;
  if (feed === undefined) throw new UsageError('--feed is required: give a feed path, or - to read it from stdin');
  const storeDir = findIngestStore(effects.cwd(), 'run');
  let judge;
  try {
    judge = effects.createJudge((await readIngestConfig(storeDir)).judge.model);
  } catch (error) {
    if (isAnticipated(error)) return { kind: 'failed', message: error.message };
    throw error;
  }

  const text = await readFeed(feed, effects);
  if (typeof text !== 'string') return text;
  let named;
  try {
    named = createFeedSources(text);
  } catch (error) {
    if (error instanceof FeedError) return { kind: 'failed', message: `${displayFeed(feed)}: ${error.message}` };
    throw error;
  }
  const sources = source === undefined ? named : named.filter((candidate) => candidate.id === source);
  if (source !== undefined && sources.length === 0) throw new UsageError(describeUnknownSource(source, named));

  try {
    const report = await runIngest({ storeDir, sources, judge, dryRun, effects });
    return { kind: 'report', report };
  } catch (error) {
    if (isAnticipated(error)) return { kind: 'failed', message: error.message };
    throw error;
  }
}

// region | Helpers

/** Describes a `--source` that the feed does not name, listing the sources that it does. */
function describeUnknownSource(source: string, named: readonly { readonly id: string }[]): string {
  const ids = named.map((candidate) => candidate.id);
  const listing = ids.length === 0 ? 'it does not name any' : `it names ${ids.join(', ')}`;
  return `--source ${source}: the feed does not name this source; ${listing}`;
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
async function readFeed(feed: string, effects: RunEffects): Promise<string | RunFeedFailure> {
  if (feed === '-') return effects.readStdin();
  try {
    return await effects.readFile(path.resolve(effects.cwd(), feed));
  } catch (error) {
    if (isMissingPathError(error)) throw new UsageError(`--feed ${feed}: file not found`);
    return { kind: 'failed', message: `${feed}: cannot be read: ${describeError(error)}` };
  }
}

// endregion | Helpers
