import { isRecord } from '@williamthorsen/toolbelt.objects';

import type { CalibrationExample } from './types.ts';

/** A line of an examples file that is not a calibration example, which rejects the whole file. */
export class ExamplesFileError extends Error {
  override readonly name = 'ExamplesFileError';

  constructor(
    /** The 1-based number of the offending line. */
    readonly line: number,
    reason: string,
  ) {
    super(`line ${line} ${reason}`);
  }
}

/**
 * Parses a JSON Lines examples file into its examples by id, in the file's order. Blank lines are skipped. A line that
 * is not an object with a string `id`, a string `state`, and a boolean `label`, or whose id an earlier line has, throws
 * an `ExamplesFileError`.
 */
export function parseExamplesText(text: string): Map<string, CalibrationExample> {
  const examples = new Map<string, CalibrationExample>();
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '') continue;
    const number = index + 1;
    const value = parseJson(line, number);
    const id = isRecord(value) ? value['id'] : undefined;
    if (!isRecord(value) || typeof id !== 'string')
      throw new ExamplesFileError(number, 'is not an object with a string id');
    const { state, label } = { state: value['state'], label: value['label'] };
    if (typeof state !== 'string' || typeof label !== 'boolean') {
      throw new ExamplesFileError(number, 'does not have a string state and a boolean label');
    }
    if (examples.has(id)) throw new ExamplesFileError(number, `repeats the id ${id}`);
    examples.set(id, { id, state, label });
  }
  return examples;
}

/** Serializes examples as JSON Lines, one compact object per line with `id`, `state`, and `label`, in map order. */
export function serializeExamples(examples: ReadonlyMap<string, CalibrationExample>): string {
  return examples
    .values()
    .map(({ id, label, state }) => `${JSON.stringify({ id, state, label })}\n`)
    .toArray()
    .join('');
}

// region | Helpers

/** Parses one line as JSON, throwing an `ExamplesFileError` that names the line when it is not JSON. */
function parseJson(line: string, number: number): unknown {
  try {
    return JSON.parse(line);
  } catch {
    throw new ExamplesFileError(number, 'is not JSON');
  }
}

// endregion | Helpers
