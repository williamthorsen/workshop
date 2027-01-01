import type { Action, Judge } from '../model/types.ts';
import { verdictKey } from './parseVerdicts.ts';

/** A group that a replay judge has no recorded verdict for, which ends the run. */
export class MissingVerdictError extends Error {
  override readonly name = 'MissingVerdictError';
}

/**
 * Creates a judge that returns the recorded actions of each group, found under `<source>/<group>` or else under the
 * group id alone, and throws a `MissingVerdictError` for a group without a recorded verdict.
 */
export function createReplayJudge(verdicts: ReadonlyMap<string, readonly Action[]>): Judge {
  return {
    judge: ({ group }) => {
      const actions = verdicts.get(verdictKey(group.id, group.source)) ?? verdicts.get(verdictKey(group.id, undefined));
      if (actions === undefined) {
        return Promise.reject(new MissingVerdictError(`no recorded verdict for ${group.source}/${group.id}`));
      }
      return Promise.resolve(actions);
    },
  };
}
