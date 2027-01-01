import { describe, expect, it } from 'vitest';

import type { Action, Group } from '../../model/types.ts';
import { buildItem } from '../../test-utils/buildItem.ts';
import { createReplayJudge, MissingVerdictError } from '../createReplayJudge.ts';

const PROPOSE: Action = { action: 'propose', items: ['m1'], summary: 'A task' };

describe(createReplayJudge, () => {
  it("returns the group's recorded actions, preferring the key with its source", async () => {
    const judge = createReplayJudge(
      new Map<string, readonly Action[]>([
        ['t1', []],
        ['mail/t1', [PROPOSE]],
        ['t2', [PROPOSE]],
      ]),
    );

    await expect(judge.judge(request('t1'))).resolves.toStrictEqual([PROPOSE]);
    await expect(judge.judge(request('t2'))).resolves.toStrictEqual([PROPOSE]);
  });

  it('rejects a group without a recorded verdict', async () => {
    const judge = createReplayJudge(new Map());

    await expect(judge.judge(request('t9'))).rejects.toThrow(
      new MissingVerdictError('no recorded verdict for mail/t9'),
    );
  });
});

// region | Helpers

/** Returns a judge request for the one-item group of source `mail` with the given id. */
function request(id: string): { group: Group; context: []; kinds: [] } {
  return { group: { source: 'mail', id, items: [buildItem({ group: id })] }, context: [], kinds: [] };
}

// endregion | Helpers
