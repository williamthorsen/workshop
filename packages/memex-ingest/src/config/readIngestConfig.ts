import fs from 'node:fs/promises';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { parse } from 'yaml';

import { createValidator, formatValidationErrors } from '../schemas/createValidator.ts';
import { CONFIG_SCHEMA, type RawIngestConfig } from './configSchema.ts';
import { parseDuration } from './parseDuration.ts';

/** The path of the ingestion config, relative to the store's directory. */
export const CONFIG_PATH = 'ingest/config.yaml';

const DEFAULT_READ_TIME_MAX_AGE = '1d';

/** A store's ingestion config, with defaults applied. */
export interface IngestConfig {
  /** The time from which a source without a state entry starts, unless `sources` overrides it. */
  readonly start: string;
  readonly sources: Readonly<Record<string, { readonly start?: string }>>;
  /** The most judge calls that one run makes. */
  readonly budget: number;
  /** Labels, matched ignoring case, whose items are never judged. */
  readonly excludeLabels: readonly string[];
  readonly excludeSenders: readonly string[];
  /** The age past which a run that finds nothing new still records its read times. */
  readonly readTimeMaxAgeMs: number;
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
    sources: raw.sources ?? {},
    budget: raw.budget,
    excludeLabels: raw['exclude-labels'] ?? [],
    excludeSenders: raw['exclude-senders'] ?? [],
    readTimeMaxAgeMs,
  };
}

const validate = createValidator().compile<RawIngestConfig>(CONFIG_SCHEMA);

// endregion | Helpers
