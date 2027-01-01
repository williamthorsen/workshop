/** A state and the questions to ask about it, keyed by an id that the consumer chooses. */
export interface DecisionRequest {
  readonly state: string;
  readonly questions: Readonly<Record<string, Question>>;
}

/** A question about the state; `levels` of a `score` question are ordered, lowest first, and number at least two. */
export type Question =
  | { readonly type: 'yes-no'; readonly instructions: string }
  | {
      readonly type: 'choice';
      readonly instructions: string;
      /** Maps each option's name to its description. */
      readonly options: Readonly<Record<string, string>>;
    }
  | { readonly type: 'score'; readonly instructions: string; readonly levels: readonly string[] };

/** The model's answer to one question. */
export type Answer =
  | {
      readonly type: 'yes-no';
      /** The probability of yes. */
      readonly probability: number;
    }
  | {
      readonly type: 'choice';
      readonly choice: string;
      /** Maps each option's name to its probability. */
      readonly probabilities: Readonly<Record<string, number>>;
      readonly confidence: number;
    }
  | {
      readonly type: 'score';
      /** The expected level index. */
      readonly score: number;
      /** Maps each level's index, as a string, to its probability. */
      readonly probabilities: Readonly<Record<string, number>>;
      readonly confidence: number;
    };

/** Why a request did not produce answers. */
export type DecisionFailureKind = 'unreachable' | 'refused' | 'malformed';

/** The outcome of a request: an answer per question id, or a failure whose kind tells a consumer how to react. */
export type DecisionResult =
  | { readonly ok: true; readonly answers: Readonly<Record<string, Answer>> }
  | { readonly ok: false; readonly kind: DecisionFailureKind; readonly message: string };
