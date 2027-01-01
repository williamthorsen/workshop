import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';
import { parse } from 'yaml';

import type { Question } from '../client/types.ts';

/** A `yes-no` question, the only kind that `calibrate` asks. */
export type YesNoQuestion = Extract<Question, { type: 'yes-no' }>;

/**
 * Parses a question file, in YAML or JSON, into a `yes-no` question. The message of a rejection names the problem,
 * without the file's path.
 */
export function readQuestion(text: string): { ok: true; question: YesNoQuestion } | { ok: false; message: string } {
  let parsed: unknown;
  try {
    parsed = parse(text);
  } catch (error) {
    return { ok: false, message: `cannot be read as YAML or JSON (${describeError(error)})` };
  }

  if (!isRecord(parsed)) return { ok: false, message: 'must be a mapping with type and instructions' };
  const unknownKey = Object.keys(parsed).find((key) => !KEYS.includes(key));
  if (unknownKey !== undefined) {
    return { ok: false, message: `unknown key "${unknownKey}"; the keys are ${KEYS.join(', ')}` };
  }
  if (parsed['type'] !== 'yes-no') {
    return { ok: false, message: `type must be yes-no, not ${JSON.stringify(parsed['type'])}` };
  }
  const instructions = parsed['instructions'];
  if (typeof instructions !== 'string' || instructions.trim() === '') {
    return { ok: false, message: 'instructions must be a non-empty string' };
  }
  return { ok: true, question: { type: 'yes-no', instructions } };
}

// region | Helpers

const KEYS: readonly string[] = ['instructions', 'type'];

// endregion | Helpers
