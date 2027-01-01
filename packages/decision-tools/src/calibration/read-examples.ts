import { isRecord } from '@williamthorsen/toolbelt.objects';

/** One labelled example of an examples file. */
export interface LabelledExample {
  readonly id: string;
  readonly state: string;
  /** True for an example on which the consumer must act. */
  readonly label: boolean;
}

/**
 * Parses an examples file, in JSON Lines, skipping blank lines. It rejects a malformed line, a duplicate id, and a file
 * without a positive or without a negative example; the message names the 1-based line, without the file's path.
 */
export function readExamples(text: string): { ok: true; examples: LabelledExample[] } | { ok: false; message: string } {
  const examples: LabelledExample[] = [];
  const lineById = new Map<string, number>();

  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '') continue;
    const lineNumber = index + 1;
    const parsed = parseExample(line);
    if (!parsed.ok) return { ok: false, message: `line ${lineNumber}: ${parsed.problem}` };

    const earlier = lineById.get(parsed.example.id);
    if (earlier !== undefined) {
      return { ok: false, message: `line ${lineNumber}: id "${parsed.example.id}" also appears on line ${earlier}` };
    }
    lineById.set(parsed.example.id, lineNumber);
    examples.push(parsed.example);
  }

  if (!examples.some((example) => example.label)) {
    return { ok: false, message: 'does not contain an example whose label is true; calibration needs at least one' };
  }
  if (!examples.some((example) => !example.label)) {
    return { ok: false, message: 'does not contain an example whose label is false; calibration needs at least one' };
  }
  return { ok: true, examples };
}

// region | Helpers

const KEYS: readonly string[] = ['id', 'label', 'state'];

/** Parses one non-blank line into an example. */
function parseExample(line: string): { ok: true; example: LabelledExample } | { ok: false; problem: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch {
    return { ok: false, problem: 'is not JSON' };
  }
  if (!isRecord(parsed)) return { ok: false, problem: 'must be an object with id, state, and label' };

  const unknownKey = Object.keys(parsed).find((key) => !KEYS.includes(key));
  if (unknownKey !== undefined) {
    return { ok: false, problem: `unknown key "${unknownKey}"; the keys are ${KEYS.join(', ')}` };
  }
  const { id, state, label } = parsed;
  if (typeof id !== 'string' || id === '') return { ok: false, problem: 'id must be a non-empty string' };
  if (typeof state !== 'string') return { ok: false, problem: 'state must be a string' };
  if (typeof label !== 'boolean') return { ok: false, problem: 'label must be true or false' };
  return { ok: true, example: { id, state, label } };
}

// endregion | Helpers
