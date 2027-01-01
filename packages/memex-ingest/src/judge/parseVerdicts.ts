import type { Action } from '../model/types.ts';
import { createValidator, formatValidationErrors } from '../schemas/createValidator.ts';

/** A line of a verdicts file that is not a recorded verdict, which rejects the whole file. */
export class VerdictsFileError extends Error {
  override readonly name = 'VerdictsFileError';
}

/** One line of a verdicts file: the actions that a judge returned for a group. */
interface VerdictLine {
  readonly group: string;
  readonly source?: string;
  readonly actions: readonly Action[];
}

/**
 * Parses a JSON Lines file of recorded verdicts into the actions of each group, keyed by `<source>/<group>`, or by the
 * group id alone for a line without `source`. Blank lines are skipped, and keys other than `group`, `source`, and
 * `actions` are ignored. A line whose actions are not the judge's actions, or whose key an earlier line has, throws a
 * `VerdictsFileError`.
 */
export function parseVerdicts(text: string): Map<string, readonly Action[]> {
  const verdicts = new Map<string, readonly Action[]>();
  for (const [index, line] of text.split('\n').entries()) {
    if (line.trim() === '') continue;
    const number = index + 1;
    const value = parseJson(line, number);
    if (!validate(value)) {
      throw new VerdictsFileError(`line ${number} is invalid: ${formatValidationErrors(validate.errors).join('; ')}`);
    }
    const key = verdictKey(value.group, value.source);
    if (verdicts.has(key)) throw new VerdictsFileError(`line ${number} repeats the verdict of ${key}`);
    verdicts.set(key, value.actions);
  }
  return verdicts;
}

/** Returns the key under which a group's verdict is recorded: `<source>/<group>`, or the group id without a source. */
export function verdictKey(group: string, source: string | undefined): string {
  return source === undefined ? group : `${source}/${group}`;
}

// region | Helpers

const NAME = { type: 'string', minLength: 1 } as const;
const ITEMS = { type: 'array', items: { type: 'string' } } as const;
const FIELDS = { type: 'object' } as const;
const BODY = { type: 'string' } as const;

const VERDICT_LINE_SCHEMA = {
  type: 'object',
  required: ['group', 'actions'],
  properties: {
    group: NAME,
    source: NAME,
    actions: {
      type: 'array',
      items: {
        oneOf: [
          {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'items', 'fields'],
            properties: { action: { const: 'create' }, items: ITEMS, fields: FIELDS, body: BODY },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'items', 'id'],
            properties: { action: { const: 'update' }, items: ITEMS, id: NAME, fields: FIELDS, body: BODY },
          },
          {
            type: 'object',
            additionalProperties: false,
            required: ['action', 'items', 'summary'],
            properties: { action: { const: 'propose' }, items: ITEMS, summary: BODY, fields: FIELDS, body: BODY },
          },
        ],
      },
    },
  },
} as const;

/** Parses one line as JSON, throwing a `VerdictsFileError` that names the line when it is not JSON. */
function parseJson(line: string, number: number): unknown {
  try {
    return JSON.parse(line);
  } catch {
    throw new VerdictsFileError(`line ${number} is not JSON`);
  }
}

const validate = createValidator().compile<VerdictLine>(VERDICT_LINE_SCHEMA);

// endregion | Helpers
