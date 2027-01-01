import { describe, expect, it } from 'vitest';

import { parseVerdicts, VerdictsFileError } from '../parseVerdicts.ts';

const CREATE = { action: 'create', items: ['m1'], fields: { 'record-type': 'event' }, body: 'Notes' };
const UPDATE = { action: 'update', items: ['m1'], id: 'r1', fields: { title: 'Paid' } };
const PROPOSE = { action: 'propose', items: ['m1'], summary: 'A task', fields: {} };

describe(parseVerdicts, () => {
  it('keys each verdict by source and group, or by group alone, ignoring other keys and blank lines', () => {
    const text = [
      JSON.stringify({ group: 't1', contextIds: [], actions: [CREATE, UPDATE], ms: 900 }),
      '',
      JSON.stringify({ source: 'chat', group: 't2', actions: [PROPOSE] }),
      JSON.stringify({ group: 't3', actions: [] }),
    ].join('\n');

    expect([...parseVerdicts(text)]).toStrictEqual([
      ['t1', [CREATE, UPDATE]],
      ['chat/t2', [PROPOSE]],
      ['t3', []],
    ]);
  });

  it.each([
    ['not JSON', '{', 'line 1 is not JSON'],
    ['without actions', JSON.stringify({ group: 't1' }), 'line 1 is invalid: /: must have required property'],
    [
      'with an update that lacks an id',
      JSON.stringify({ group: 't1', actions: [{ action: 'update', items: [] }] }),
      'line 1 is invalid',
    ],
    [
      'a repeated group',
      `${JSON.stringify({ group: 't1', actions: [] })}\n${JSON.stringify({ group: 't1', actions: [] })}`,
      'line 2 repeats the verdict of t1',
    ],
  ])('rejects a line that is %s', (_case, text, message) => {
    expect(() => parseVerdicts(text)).toThrow(VerdictsFileError);
    expect(() => parseVerdicts(text)).toThrow(message);
  });
});
