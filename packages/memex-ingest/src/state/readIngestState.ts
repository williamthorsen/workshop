import fs from 'node:fs/promises';
import path from 'node:path';

import { describeError } from '@williamthorsen/toolbelt.errors';
import { isMissingPathError } from '@williamthorsen/toolbelt.errors/candidate';

import type { IngestState } from '../model/types.ts';
import { createValidator, formatValidationErrors } from '../schemas/createValidator.ts';
import { type RawIngestState, STATE_SCHEMA } from './stateSchema.ts';

/** The path of the ingestion state, relative to the store's directory. */
export const STATE_PATH = 'ingest/state.json';

/** An `ingest/state.json` that does not parse or violates the state's schema. */
export class IngestStateError extends Error {
  override readonly name = 'IngestStateError';

  constructor(
    readonly file: string,
    readonly violations: readonly string[],
  ) {
    super(`${file} is invalid:\n${violations.map((violation) => `  ${violation}`).join('\n')}`);
  }
}

/** Reads the ingestion state of the store at `storeDir`; a store without a state file has an empty state. */
export async function readIngestState(storeDir: string): Promise<IngestState> {
  const file = path.join(storeDir, STATE_PATH);
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (error) {
    if (isMissingPathError(error)) return {};
    throw new IngestStateError(file, [`/: cannot be read: ${describeError(error)}`]);
  }

  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    throw new IngestStateError(file, [`/: ${describeError(error)}`]);
  }
  if (!validate(raw)) throw new IngestStateError(file, formatValidationErrors(validate.errors));

  return Object.fromEntries(
    Object.entries(raw.sources).map(([id, entry]) => [
      id,
      { cursor: entry.cursor, watermark: entry.watermark, readAt: entry['read-at'] },
    ]),
  );
}

/** Reads the text of `ingest/state.json`, or returns `undefined` when the file does not exist. */
export async function readIngestStateText(storeDir: string): Promise<string | undefined> {
  try {
    return await fs.readFile(path.join(storeDir, STATE_PATH), 'utf8');
  } catch (error) {
    if (isMissingPathError(error)) return undefined;
    throw error;
  }
}

// region | Helpers

const validate = createValidator().compile<RawIngestState>(STATE_SCHEMA);

// endregion | Helpers
