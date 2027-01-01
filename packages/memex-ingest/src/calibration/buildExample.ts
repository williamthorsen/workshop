import type { MemexRecord } from '@williamthorsen/memex';

import type { Action, Group, WritableKind } from '../model/types.ts';
import { buildTriageState } from '../triage/buildTriageState.ts';
import type { CalibrationExample } from './types.ts';

/**
 * Builds the calibration example of a judged group: its id names the source, the group, and the group's newest item,
 * its state is the triage's, and its label is whether the judge returned any action.
 */
export function buildExample(
  group: Group,
  context: readonly MemexRecord[],
  kinds: readonly WritableKind[],
  actions: readonly Action[],
  maxChars: number,
): CalibrationExample {
  const newest = group.items.at(-1);
  if (newest === undefined) throw new Error(`group ${group.id} of ${group.source} has no items`);
  return {
    id: `${group.source}/${group.id}/${newest.id}`,
    state: buildTriageState(group, context, kinds, maxChars),
    label: actions.length > 0,
  };
}
