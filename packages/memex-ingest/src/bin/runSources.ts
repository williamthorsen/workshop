import path from 'node:path';

import { AnthropicError } from '@anthropic-ai/sdk';
import { UsageError } from '@williamthorsen/toolbelt.cli/candidate';
import { describeError } from '@williamthorsen/toolbelt.errors';
import { isMissingPathError } from '@williamthorsen/toolbelt.errors/candidate';

import { ExamplesFileError, parseExamplesText, serializeExamples } from '../calibration/examples-file.ts';
import type { CalibrationExample, ExamplesOptions } from '../calibration/types.ts';
import { IngestCommitError } from '../commit/IngestCommitError.ts';
import { CONFIG_PATH, type IngestConfig, IngestConfigError, readIngestConfig } from '../config/readIngestConfig.ts';
import { createFeedSources } from '../feed/createFeedSources.ts';
import { FeedError } from '../feed/parseFeed.ts';
import { createGmailSource } from '../gmail/createGmailSource.ts';
import { createGmailTokenProvider } from '../gmail/createGmailTokenProvider.ts';
import { createReplayJudge, MissingVerdictError } from '../judge/createReplayJudge.ts';
import { parseVerdicts, VerdictsFileError } from '../judge/parseVerdicts.ts';
import { StateLockHeldError } from '../lock/acquireStateLock.ts';
import type { Judge, Source } from '../model/types.ts';
import { type IngestReport, runIngest, type TriageOptions } from '../run/runIngest.ts';
import { IngestStateError } from '../state/readIngestState.ts';
import { compareCodePoints } from '../text/compareCodePoints.ts';
import { createDecisionTriage } from '../triage/createDecisionTriage.ts';
import { ExamplesWriteError } from './ExamplesWriteError.ts';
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
  /** The examples file's path, relative to the working directory, when the run records calibration examples. */
  readonly examples: string | undefined;
  /** A file of recorded verdicts, relative to the working directory, that the run replays in place of the judge. */
  readonly verdicts: string | undefined;
  readonly effects: RunEffects;
}

/** What `memex-ingest run` did, or the anticipated failure that stopped it. */
export type RunSourcesResult =
  | RunSourcesFailure
  | {
      readonly kind: 'report';
      readonly report: IngestReport;
      readonly examples?: RunSourcesExamples;
    };

/** The examples file of a run with `--examples`, open for the run to merge examples into. */
interface OpenedExamples {
  readonly kind: 'opened';
  readonly path: string;
  readonly written: () => number;
  readonly options: ExamplesOptions;
}

/** The examples file as `--examples` named it, and the examples that the run recorded, replacements included. */
export interface RunSourcesExamples {
  readonly path: string;
  readonly written: number;
}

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
 * that neither set contains, and for `examples` in a store whose config does not declare `triage`. The config is read
 * before the feed, so an invalid config never takes the state's lock, and a given feed is read and validated even
 * when `source` selects a Gmail source. With `examples`, the run does not triage: It reads and validates the examples
 * file and writes it back before it reads any source, then merges each judged group's example into it by id and
 * writes it again. With `verdicts`, which requires `examples` and `dryRun`, the run replays the recorded actions of
 * each group in place of the judge, without the config's budget, and never reaches the model's API.
 */
export async function runSources(options: RunSourcesOptions): Promise<RunSourcesResult> {
  const { dryRun, effects, examples: examplesPath, feed, source } = options;
  checkVerdictsUsage(options);
  const storeDir = findIngestStore(effects.cwd(), 'run');
  let config;
  try {
    config = await readIngestConfig(storeDir);
  } catch (error) {
    if (isAnticipated(error)) return { kind: 'failed', message: error.message };
    throw error;
  }

  const created = await createRunJudge(options.verdicts, config, effects);
  if (created.kind === 'failed') return created;
  const { judge } = created;

  const examples = await openExamples(examplesPath, config, effects);
  if (examples?.kind === 'failed') return examples;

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
    const screening = resolveScreening(examples, config, effects);
    const budget = replayBudget(options);
    const report = await runIngest({ storeDir, sources, judge, dryRun, effects, ...screening, ...budget });
    return { kind: 'report', report, ...summarizeExamples(examples) };
  } catch (error) {
    if (isAnticipated(error)) return { kind: 'failed', message: error.message };
    throw error;
  }
}

// region | Helpers

/** Throws a `UsageError` for `verdicts` without both `examples` and `dryRun`, the only run that may replay verdicts. */
function checkVerdictsUsage(options: RunSourcesOptions): void {
  if (options.verdicts === undefined || (options.examples !== undefined && options.dryRun)) return;
  throw new UsageError(
    `--verdicts ${options.verdicts}: requires --examples and --dry-run, because replayed verdicts only build examples`,
  );
}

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

/**
 * Creates the run's judge: a replay of the verdicts file at `verdictsPath` when one is given, or the judge that
 * `createJudge` makes for the config's model. A verdicts path that does not exist is a usage error, and a file that
 * cannot be read or is invalid is a failure of the run.
 */
async function createRunJudge(
  verdictsPath: string | undefined,
  config: IngestConfig,
  effects: RunEffects,
): Promise<RunSourcesFailure | { readonly kind: 'judge'; readonly judge: Judge }> {
  if (verdictsPath === undefined) {
    try {
      return { kind: 'judge', judge: effects.createJudge(config.judge.model) };
    } catch (error) {
      if (isAnticipated(error)) return { kind: 'failed', message: error.message };
      throw error;
    }
  }
  let text;
  try {
    text = await effects.readFile(path.resolve(effects.cwd(), verdictsPath));
  } catch (error) {
    if (isMissingPathError(error)) throw new UsageError(`--verdicts ${verdictsPath}: file not found`);
    return { kind: 'failed', message: `${verdictsPath}: cannot be read: ${describeError(error)}` };
  }
  try {
    return { kind: 'judge', judge: createReplayJudge(parseVerdicts(text)) };
  } catch (error) {
    if (error instanceof VerdictsFileError) return { kind: 'failed', message: `${verdictsPath}: ${error.message}` };
    throw error;
  }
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
    error instanceof ExamplesWriteError ||
    error instanceof IngestCommitError ||
    error instanceof IngestConfigError ||
    error instanceof IngestStateError ||
    error instanceof MissingVerdictError ||
    error instanceof StateLockHeldError
  );
}

/**
 * Reads the examples file at `examplesPath`, which may not exist, validates it, and writes it back to prove that it is
 * writable, then returns the `examples` option of the run, whose `record` merges an example by id and writes the file
 * again; returns `undefined` without a path. Throws a `UsageError` for a config without `triage`, whose `max-chars`
 * decides the state's layout.
 */
async function openExamples(
  examplesPath: string | undefined,
  config: IngestConfig,
  effects: RunEffects,
): Promise<OpenedExamples | RunSourcesFailure | undefined> {
  if (examplesPath === undefined) return undefined;
  if (config.triage === undefined) {
    throw new UsageError(
      `--examples ${examplesPath}: ${CONFIG_PATH} must declare triage, whose max-chars bounds the examples' state`,
    );
  }
  const file = path.resolve(effects.cwd(), examplesPath);
  let examples: Map<string, CalibrationExample>;
  try {
    examples = parseExamplesText(await readExistingFile(file, effects));
  } catch (error) {
    const reason = error instanceof ExamplesFileError ? error.message : `cannot be read: ${describeError(error)}`;
    return { kind: 'failed', message: `${examplesPath}: ${reason}` };
  }

  async function writeExamples(): Promise<void> {
    try {
      await effects.writeFile(file, serializeExamples(examples));
    } catch (error) {
      throw new ExamplesWriteError(`${examplesPath}: cannot be written: ${describeError(error)}`, { cause: error });
    }
  }

  try {
    await writeExamples();
  } catch (error) {
    if (error instanceof ExamplesWriteError) return { kind: 'failed', message: error.message };
    throw error;
  }
  let written = 0;
  return {
    kind: 'opened',
    path: examplesPath,
    written: () => written,
    options: {
      maxChars: config.triage.maxChars,
      record: async (example) => {
        examples.set(example.id, example);
        written += 1;
        await writeExamples();
      },
    },
  };
}

/** Reads a file's text, or returns an empty text when the file does not exist. */
async function readExistingFile(file: string, effects: RunEffects): Promise<string> {
  try {
    return await effects.readFile(file);
  } catch (error) {
    if (isMissingPathError(error)) return '';
    throw error;
  }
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

/** Returns an unbounded budget for a run that replays verdicts, which spends no judge calls, and nothing otherwise. */
function replayBudget(options: RunSourcesOptions): { readonly budget?: number } {
  return options.verdicts === undefined ? {} : { budget: Infinity };
}

/**
 * Returns the run's options that decide which groups reach the judge: the config's triage, or, for a run with
 * examples, the examples option and no triage.
 */
function resolveScreening(
  examples: OpenedExamples | undefined,
  config: IngestConfig,
  effects: RunEffects,
): { readonly examples?: ExamplesOptions; readonly triage?: TriageOptions } {
  if (examples !== undefined) return { examples: examples.options };
  const triage = createConfiguredTriage(config, effects);
  return triage === undefined ? {} : { triage };
}

/** Returns the examples member of a run's result, which only a run with examples has. */
function summarizeExamples(examples: OpenedExamples | undefined): { readonly examples?: RunSourcesExamples } {
  return examples === undefined ? {} : { examples: { path: examples.path, written: examples.written() } };
}

// endregion | Helpers
