import { describe, expect, it } from 'vitest';

import { parseAnswers } from '../parse-answers.ts';
import type { DecisionRequest } from '../types.ts';

const request: DecisionRequest = {
  state: 'state',
  questions: {
    act: { type: 'yes-no', instructions: 'Act?' },
    kind: { type: 'choice', instructions: 'Kind?', options: { a: 'A', b: 'B' } },
    urgency: { type: 'score', instructions: 'Urgency?', levels: ['low', 'high'] },
  },
};

const wireAnswers = {
  act: { type: 'noul', noul: 0.03 },
  kind: { type: 'choice', choice: 'a', probabilities: { a: 0.8, b: 0.2 }, confidence: 0.6 },
  urgency: {
    type: 'score',
    score: 0.25,
    legend: { 0: 'low', 1: 'high' },
    probabilities: { 0: 0.75, 1: 0.25 },
    confidence: 0.5,
  },
};

describe(parseAnswers, () => {
  it('reads each wire answer as the public answer to its question', () => {
    expect(parseAnswers({ id: 'x', answers: wireAnswers }, request)).toStrictEqual({
      ok: true,
      answers: {
        act: { type: 'yes-no', probability: 0.03 },
        kind: { type: 'choice', choice: 'a', probabilities: { a: 0.8, b: 0.2 }, confidence: 0.6 },
        urgency: { type: 'score', score: 0.25, probabilities: { 0: 0.75, 1: 0.25 }, confidence: 0.5 },
      },
    });
  });

  it('ignores an answer to an id that the request did not ask about', () => {
    const result = parseAnswers({ answers: { ...wireAnswers, extra: { type: 'noul', noul: 1 } } }, request);

    expect(result.ok && Object.keys(result.answers)).toStrictEqual(['act', 'kind', 'urgency']);
  });

  it('reports a body without answers', () => {
    expect(parseAnswers({ error: 'x' }, request)).toStrictEqual({
      ok: false,
      message: 'the body does not contain answers',
    });
  });

  it('reports a missing answer by its id', () => {
    const { act: _omitted, ...rest } = wireAnswers;

    expect(parseAnswers({ answers: rest }, request)).toStrictEqual({
      ok: false,
      message: 'the answer to "act" is missing or is not a yes-no answer',
    });
  });

  it('reports an answer whose type differs from its question', () => {
    expect(parseAnswers({ answers: { ...wireAnswers, urgency: wireAnswers.kind } }, request)).toStrictEqual({
      ok: false,
      message: 'the answer to "urgency" is missing or is not a score answer',
    });
  });

  it('reports a probability that is not a number', () => {
    const answers = { ...wireAnswers, kind: { ...wireAnswers.kind, probabilities: { a: '0.8' } } };

    expect(parseAnswers({ answers }, request).ok).toBe(false);
  });
});
