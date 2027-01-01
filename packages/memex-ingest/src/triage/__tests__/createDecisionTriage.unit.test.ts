import type {
  DecisionClient,
  DecisionFailureKind,
  DecisionRequest,
  DecisionResult,
} from '@williamthorsen/decision-tools';
import { describe, expect, it } from 'vitest';

import type { JudgeRequest } from '../../model/types.ts';
import { buildItem } from '../../test-utils/buildItem.ts';
import { buildTriageState } from '../buildTriageState.ts';
import { createDecisionTriage, TRIAGE_QUESTION } from '../createDecisionTriage.ts';

const REQUEST: JudgeRequest = {
  group: { source: 'mail', id: 't1', items: [buildItem({ text: 'Invoice 2291 is due.' })] },
  context: [],
  kinds: [{ recordType: 'event', actions: ['create'], schema: {} }],
};

describe(createDecisionTriage, () => {
  it('asks the triage question about the bounded state and returns the probability of yes', async () => {
    const client = createFakeClient({ ok: true, answers: { triage: { type: 'yes-no', probability: 0.03 } } });

    const verdict = await createDecisionTriage({ client, maxChars: 8 }).triage(REQUEST);

    expect(verdict).toStrictEqual({ ok: true, score: 0.03 });
    expect(client.requests).toStrictEqual([
      {
        state: buildTriageState(REQUEST.group, REQUEST.context, REQUEST.kinds, 8),
        questions: { triage: { type: 'yes-no', instructions: TRIAGE_QUESTION } },
      },
    ]);
  });

  it.each<DecisionFailureKind>(['unreachable', 'refused', 'malformed'])(
    'returns a %s failure of the client as the verdict',
    async (kind) => {
      const client = createFakeClient({ ok: false, kind, message: 'it failed' });

      await expect(createDecisionTriage({ client, maxChars: 100 }).triage(REQUEST)).resolves.toStrictEqual({
        ok: false,
        kind,
        message: 'it failed',
      });
    },
  );
});

// region | Helpers

/** Returns a client that records each request and answers every one with `result`. */
function createFakeClient(result: DecisionResult): DecisionClient & { readonly requests: DecisionRequest[] } {
  const requests: DecisionRequest[] = [];
  return {
    requests,
    ask: (request) => {
      requests.push(request);
      return Promise.resolve(result);
    },
  };
}

// endregion | Helpers
