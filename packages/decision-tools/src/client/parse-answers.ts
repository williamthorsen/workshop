import { isRecord } from '@williamthorsen/toolbelt.objects';

import type { Answer, DecisionRequest, Question } from './types.ts';

/**
 * Reads the answers from a `/v1/systemone` response body, one per question of the request. Returns a message naming
 * the first problem when the body lacks an answer or holds one of another type; an answer to an id that the request
 * did not ask about is ignored.
 */
export function parseAnswers(
  body: unknown,
  request: DecisionRequest,
): { ok: true; answers: Record<string, Answer> } | { ok: false; message: string } {
  if (!isRecord(body) || !isRecord(body['answers'])) return { ok: false, message: 'the body does not contain answers' };

  const answers: Record<string, Answer> = {};
  for (const [id, question] of Object.entries(request.questions)) {
    const answer = parseAnswer(body['answers'][id], question);
    if (answer === undefined) {
      return { ok: false, message: `the answer to "${id}" is missing or is not a ${question.type} answer` };
    }
    answers[id] = answer;
  }
  return { ok: true, answers };
}

// region | Helpers

/** Returns true when every value of the record is a finite number. */
function isNumberRecord(value: unknown): value is Record<string, number> {
  return isRecord(value) && Object.values(value).every((entry) => Number.isFinite(entry));
}

/** Reads one wire answer as the public answer to `question`, or returns `undefined` when it does not match. */
function parseAnswer(value: unknown, question: Question): Answer | undefined {
  if (!isRecord(value)) return undefined;

  switch (question.type) {
    case 'yes-no':
      return value['type'] === 'noul' && typeof value['noul'] === 'number' && Number.isFinite(value['noul'])
        ? { type: 'yes-no', probability: value['noul'] }
        : undefined;
    case 'choice':
      return value['type'] === 'choice' &&
        typeof value['choice'] === 'string' &&
        isNumberRecord(value['probabilities']) &&
        typeof value['confidence'] === 'number'
        ? {
            type: 'choice',
            choice: value['choice'],
            probabilities: value['probabilities'],
            confidence: value['confidence'],
          }
        : undefined;
    case 'score':
      return value['type'] === 'score' &&
        typeof value['score'] === 'number' &&
        isNumberRecord(value['probabilities']) &&
        typeof value['confidence'] === 'number'
        ? {
            type: 'score',
            score: value['score'],
            probabilities: value['probabilities'],
            confidence: value['confidence'],
          }
        : undefined;
  }
}

// endregion | Helpers
