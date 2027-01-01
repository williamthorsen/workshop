import { describe, expect, it } from 'vitest';

import { toWireRequest } from '../to-wire-request.ts';

describe(toWireRequest, () => {
  it('maps each question type to its wire name and moves options and levels into criteria', () => {
    expect(
      toWireRequest({
        state: 'Invoice 2291 from Acme Hosting.',
        questions: {
          act: { type: 'yes-no', instructions: 'Should the judge read this?' },
          kind: { type: 'choice', instructions: 'Which kind?', options: { event: 'A dated event.', none: 'Nothing.' } },
          urgency: { type: 'score', instructions: 'How urgent?', levels: ['low', 'high'] },
        },
      }),
    ).toStrictEqual({
      state: 'Invoice 2291 from Acme Hosting.',
      questions: {
        act: { type: 'noul', instructions: 'Should the judge read this?' },
        kind: { type: 'choice', instructions: 'Which kind?', criteria: { event: 'A dated event.', none: 'Nothing.' } },
        urgency: { type: 'score', instructions: 'How urgent?', criteria: ['low', 'high'] },
      },
    });
  });
});
