import type { DecisionClient } from '@williamthorsen/decision-tools';

import type { Triage } from '../model/types.ts';
import { buildTriageState } from './buildTriageState.ts';

/** The question whose probability of yes the threshold is calibrated against; changing it invalidates a threshold. */
export const TRIAGE_QUESTION = 'Should this exchange lead to a new or changed record of one of the writable kinds?';

/** The settings of a triage that asks a decision model. */
export interface DecisionTriageOptions {
  readonly client: DecisionClient;
  /** The most characters of the group's item text that the state contains. */
  readonly maxChars: number;
}

/**
 * Creates a triage that asks a decision-model server, through `client`, whether a group should lead to a new or
 * changed record, and returns the probability of yes as the score, or the client's failure.
 */
export function createDecisionTriage(options: DecisionTriageOptions): Triage {
  return {
    triage: async ({ group, context, kinds }) => {
      const result = await options.client.ask({
        state: buildTriageState(group, context, kinds, options.maxChars),
        questions: { triage: { type: 'yes-no', instructions: TRIAGE_QUESTION } },
      });
      if (!result.ok) return { ok: false, kind: result.kind, message: result.message };
      // The client already reports a missing or mistyped answer as `malformed`; this check narrows the type.
      const answer = result.answers['triage'];
      if (answer?.type !== 'yes-no') return { ok: false, kind: 'malformed', message: 'the answer is not yes-no' };
      return { ok: true, score: answer.probability };
    },
  };
}
