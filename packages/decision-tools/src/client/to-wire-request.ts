import type { DecisionRequest, Question } from './types.ts';

/** Returns the request body that the server's `/v1/systemone` endpoint accepts. */
export function toWireRequest(request: DecisionRequest): WireRequest {
  return {
    state: request.state,
    questions: Object.fromEntries(
      Object.entries(request.questions).map(([id, question]) => [id, toWireQuestion(question)]),
    ),
  };
}

/** The body posted to `/v1/systemone`, in the vendor's vocabulary. */
export interface WireRequest {
  readonly state: string;
  readonly questions: Record<string, WireQuestion>;
}

/** A question as the vendor names it: `noul` for yes-no, and `criteria` for the options or the levels. */
export type WireQuestion =
  | { readonly type: 'noul'; readonly instructions: string }
  | { readonly type: 'choice'; readonly instructions: string; readonly criteria: Readonly<Record<string, string>> }
  | { readonly type: 'score'; readonly instructions: string; readonly criteria: readonly string[] };

// region | Helpers

/** Maps one public question to its wire form. */
function toWireQuestion(question: Question): WireQuestion {
  switch (question.type) {
    case 'yes-no':
      return { type: 'noul', instructions: question.instructions };
    case 'choice':
      return { type: 'choice', instructions: question.instructions, criteria: question.options };
    case 'score':
      return { type: 'score', instructions: question.instructions, criteria: question.levels };
  }
}

// endregion | Helpers
