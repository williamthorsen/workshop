import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';

import type { Action } from '../model/types.ts';
import { createValidator, formatValidationErrors } from '../schemas/createValidator.ts';
import { JudgeOutputError } from './JudgeOutputError.ts';

/** One action as the model returns it, with every key present and `fields` as a JSON-encoded object. */
interface RawAction {
  readonly action: 'create' | 'propose' | 'update';
  readonly items: readonly string[];
  readonly id: string | null;
  readonly summary: string | null;
  readonly fields: string | null;
  readonly body: string | null;
}

const NULLABLE_STRING = { anyOf: [{ type: 'string' }, { type: 'null' }] } as const;

/**
 * The JSON Schema to which structured outputs constrain the judge's reply. `fields` is a JSON-encoded string because
 * structured outputs require `additionalProperties: false` on every object, and a record's fields are free-form.
 */
export const ACTION_ENVELOPE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['actions'],
  properties: {
    actions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['action', 'items', 'id', 'summary', 'fields', 'body'],
        properties: {
          action: { enum: ['create', 'update', 'propose'] },
          items: { type: 'array', items: { type: 'string' } },
          id: NULLABLE_STRING,
          summary: NULLABLE_STRING,
          fields: NULLABLE_STRING,
          body: NULLABLE_STRING,
        },
      },
    },
  },
} as const;

/** Parses the text of the judge's reply into actions, throwing a `JudgeOutputError` that names what is invalid. */
export function parseActionEnvelope(text: string): Action[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new JudgeOutputError(`the reply is not JSON: ${describeError(error)}`);
  }
  if (!validate(parsed)) {
    throw new JudgeOutputError(
      `the reply is not a list of actions: ${formatValidationErrors(validate.errors).join('; ')}`,
    );
  }
  return parsed.actions.map((raw, index) => toAction(raw, `/actions/${index}`));
}

// region | Helpers

/** Decodes an action's `fields`, which must be a JSON object. */
function decodeFields(fields: string, at: string): Record<string, unknown> {
  let decoded: unknown;
  try {
    decoded = JSON.parse(fields);
  } catch {
    throw new JudgeOutputError(`${at}/fields: is not JSON`);
  }
  if (!isRecord(decoded)) throw new JudgeOutputError(`${at}/fields: is not a JSON object`);
  return decoded;
}

/** Maps one raw action to an `Action`, requiring the keys that its kind of action needs and dropping the nulls. */
function toAction(raw: RawAction, at: string): Action {
  const fields = raw.fields === null ? undefined : decodeFields(raw.fields, at);
  const body = raw.body === null ? {} : { body: raw.body };
  switch (raw.action) {
    case 'create':
      if (fields === undefined) throw new JudgeOutputError(`${at}: a create needs fields`);
      return { action: 'create', items: raw.items, fields, ...body };
    case 'update':
      if (raw.id === null) throw new JudgeOutputError(`${at}: an update needs the id of a context record`);
      return { action: 'update', items: raw.items, id: raw.id, ...(fields !== undefined && { fields }), ...body };
    case 'propose':
      if (raw.summary === null) throw new JudgeOutputError(`${at}: a proposal needs a summary`);
      return {
        action: 'propose',
        items: raw.items,
        summary: raw.summary,
        ...(fields !== undefined && { fields }),
        ...body,
      };
  }
}

const validate = createValidator().compile<{ readonly actions: readonly RawAction[] }>(ACTION_ENVELOPE_SCHEMA);

// endregion | Helpers
