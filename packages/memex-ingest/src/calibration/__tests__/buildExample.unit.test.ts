import { describe, expect, it } from 'vitest';

import type { Group, WritableKind } from '../../model/types.ts';
import { buildItem } from '../../test-utils/buildItem.ts';
import { buildTriageState } from '../../triage/buildTriageState.ts';
import { buildExample } from '../buildExample.ts';

const KINDS: WritableKind[] = [{ recordType: 'event', actions: ['create'], schema: {} }];
const GROUP: Group = {
  source: 'mail',
  id: 't1',
  items: [buildItem({ id: 'm1', time: '2026-12-02T08:00:00Z' }), buildItem({ id: 'm2', time: '2026-12-02T09:00:00Z' })],
};

describe(buildExample, () => {
  it("names the source, the group, and its newest item, and builds the triage's state", () => {
    expect(buildExample(GROUP, [], KINDS, [], 100)).toStrictEqual({
      id: 'mail/t1/m2',
      state: buildTriageState(GROUP, [], KINDS, 100),
      label: false,
    });
  });

  it('labels a group on which the judge returned an action, a proposal included', () => {
    const example = buildExample(GROUP, [], KINDS, [{ action: 'propose', items: ['m1'], summary: 'A task' }], 100);

    expect(example.label).toBe(true);
  });
});
