import fs from 'node:fs/promises';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { parse } from 'yaml';

import { createValidator, formatValidationErrors } from '../schemas/createValidator.ts';
import { CONFIG_SCHEMA, type RawIngestConfig, type RawSourceEntry } from './configSchema.ts';
import { parseDuration } from './parseDuration.ts';

/** The path of the ingestion config, relative to the store's directory. */
export const CONFIG_PATH = 'ingest/config.yaml';

/** The model that judges a group when the config does not name one. */
export const DEFAULT_JUDGE_MODEL = 'claude-opus-5-5';

const DEFAULT_READ_TIME_MAX_AGE = '1d';
const DEFAULT_MAX_CONTEXT_RECORDS = 50;

/** A store's ingestion config, with defaults applied. */
export interface IngestConfig {
  /** The time from which a source without a state entry starts, unless `sources` overrides it. */
  readonly start: string;
  /** Per source id, a start override for a feed source, or a Gmail source that the run reads. */
  readonly sources: Readonly<Record<string, SourceConfig>>;
  /** The most judge calls that one run makes. */
  readonly budget: number;
  /** Labels, matched ignoring case, whose items are never judged. */
  readonly excludeLabels: readonly string[];
  readonly excludeSenders: readonly string[];
  /** The age past which a run that finds nothing new still records its read times. */
  readonly readTimeMaxAgeMs: number;
  /** The command, as an argv list, that a run runs in the store's directory after each commit. */
  readonly afterCommit: readonly string[] | undefined;
  /** The kinds that a run may write; empty when the config does not list any, and the run then writes nothing. */
  readonly kinds: readonly ConfiguredKind[];
  /** The type and kind of an evidence record; present whenever `kinds` is not empty. */
  readonly evidence: { readonly recordType: string; readonly kind: string } | undefined;
  readonly context: ContextConfig;
  readonly judge: JudgeConfig;
  /** The decision model that skips groups before the judge; absent when the config does not declare one. */
  readonly triage: TriageConfig | undefined;
}

/** A `sources` entry: a start override for a feed source, or a Gmail source. */
export type SourceConfig = StartOverride | GmailSourceConfig;

/** A `sources` entry that overrides the start of a source that another set, such as a feed, supplies. */
export interface StartOverride {
  readonly type?: undefined;
  readonly start?: string;
}

/** A Gmail mailbox that the run reads with the credential that `auth gmail` stored for `account`. */
export interface GmailSourceConfig {
  readonly type: 'gmail';
  readonly account: string;
  readonly start?: string;
}

/** A writable kind as the config declares it, before it is checked against the store. */
export interface ConfiguredKind {
  readonly recordType: string;
  readonly kind?: string;
  readonly actions: readonly ('create' | 'update')[];
  readonly guidance?: string;
}

/** What the run adds to a group's context. */
export interface ContextConfig {
  /** The most records in one group's context. */
  readonly maxRecords: number;
  /** The contact kind of an entity whose value matches a sender's address. */
  readonly senderContact: string;
  /** The records that reference the sender's entity and belong in the context. */
  readonly linked: readonly LinkedRecords[];
}

/** How the run's judge calls its model. */
export interface JudgeConfig {
  readonly model: string;
}

/** How the run's triage asks a decision model whether a group should reach the judge. */
export interface TriageConfig {
  /** The full URL of the decision-model server's `/v1/systemone` route. */
  readonly endpoint: string;
  /** The catalogue entry against which `threshold` was calibrated, which the report names beside each skip. */
  readonly model: string;
  /** The probability of yes below which a group is skipped. */
  readonly threshold: number;
  /** The most characters of the group's item text that the state contains, the newest items kept. */
  readonly maxChars: number;
}

/** Records of a type, and optionally a kind, whose listed fields equal the given values. */
export interface LinkedRecords {
  readonly recordType: string;
  readonly kind?: string;
  readonly fields: Readonly<Record<string, string | number | boolean>>;
}

/** An `ingest/config.yaml` that is missing, does not parse, or violates the config's schema. */
export class IngestConfigError extends Error {
  override readonly name = 'IngestConfigError';

  constructor(
    readonly file: string,
    readonly violations: readonly string[],
  ) {
    super(`${file} is invalid:\n${violations.map((violation) => `  ${violation}`).join('\n')}`);
  }
}

/** Parses and validates the text of an ingestion config; `file` names it in any error. */
export function parseIngestConfig(text: string, file: string): IngestConfig {
  let raw: unknown;
  try {
    raw = parse(text);
  } catch (error) {
    throw new IngestConfigError(file, [`/: ${describeError(error)}`]);
  }
  if (!validate(raw)) throw new IngestConfigError(file, formatValidationErrors(validate.errors));
  return toConfig(raw);
}

/** Reads and validates the ingestion config of the store at `storeDir`. */
export async function readIngestConfig(storeDir: string): Promise<IngestConfig> {
  const file = path.join(storeDir, CONFIG_PATH);
  const text = await readText(file);
  return parseIngestConfig(text, file);
}

// region | Helpers

/** Reads a file as UTF-8, reporting a failure as an `IngestConfigError`. */
async function readText(file: string): Promise<string> {
  try {
    return await fs.readFile(file, 'utf8');
  } catch (error) {
    throw new IngestConfigError(file, [`/: cannot be read: ${describeError(error)}`]);
  }
}

/** Converts a validated config to its typed form with defaults applied. */
function toConfig(raw: RawIngestConfig): IngestConfig {
  const maxAge = raw['read-time-max-age'] ?? DEFAULT_READ_TIME_MAX_AGE;
  const readTimeMaxAgeMs = parseDuration(maxAge);
  // The schema's pattern admits only durations that `parseDuration` reads.
  if (readTimeMaxAgeMs === undefined) throw new Error(`unreadable duration: ${maxAge}`);
  return {
    start: raw.start,
    sources: Object.fromEntries(Object.entries(raw.sources ?? {}).map(([id, entry]) => [id, toSourceConfig(entry)])),
    budget: raw.budget,
    excludeLabels: raw['exclude-labels'] ?? [],
    excludeSenders: raw['exclude-senders'] ?? [],
    readTimeMaxAgeMs,
    afterCommit: raw['after-commit'],
    kinds: (raw.kinds ?? []).map((entry) => ({
      recordType: entry['record-type'],
      actions: entry.actions,
      ...(entry.kind !== undefined && { kind: entry.kind }),
      ...(entry.guidance !== undefined && { guidance: entry.guidance }),
    })),
    evidence:
      raw.evidence === undefined
        ? undefined
        : { recordType: raw.evidence['record-type'] ?? 'document', kind: raw.evidence.kind },
    context: {
      maxRecords: raw.context?.['max-records'] ?? DEFAULT_MAX_CONTEXT_RECORDS,
      senderContact: raw.context?.['sender-contact'] ?? 'email',
      linked: (raw.context?.linked ?? []).map((entry) => ({
        recordType: entry['record-type'],
        fields: entry.fields ?? {},
        ...(entry.kind !== undefined && { kind: entry.kind }),
      })),
    },
    judge: { model: raw.judge?.model ?? DEFAULT_JUDGE_MODEL },
    triage:
      raw.triage === undefined
        ? undefined
        : {
            endpoint: raw.triage.endpoint,
            model: raw.triage.model,
            threshold: raw.triage.threshold,
            maxChars: raw.triage['max-chars'],
          },
  };
}

/** Converts a validated `sources` entry to its typed form. */
function toSourceConfig(entry: RawSourceEntry): SourceConfig {
  const start = entry.start === undefined ? {} : { start: entry.start };
  if (entry.type === undefined) return start;
  // The schema's `dependentRequired` makes `account` present whenever `type` is.
  if (entry.account === undefined) throw new Error('a gmail source without an account');
  return { type: entry.type, account: entry.account, ...start };
}

const validate = createValidator().compile<RawIngestConfig>(CONFIG_SCHEMA);

// endregion | Helpers
