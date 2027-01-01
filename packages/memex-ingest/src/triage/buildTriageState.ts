import type { MemexRecord } from '@williamthorsen/memex';

import type { Group, WritableKind } from '../model/types.ts';

/**
 * Builds the state about which the triage question is asked: the writable kinds, then the context records and the
 * items as the judge reads them. The items' text is bounded by `maxChars`, summed over the items: The newest items are
 * kept whole, the oldest kept item may be cut at its end, and older items are dropped. The layout and the bound are
 * those against which the threshold is calibrated, so a change to either invalidates a configured threshold.
 */
export function buildTriageState(
  group: Group,
  context: readonly MemexRecord[],
  kinds: readonly WritableKind[],
  maxChars: number,
): string {
  const records = context.map((record) => ({
    id: record.id,
    path: record.path,
    fields: record.fields,
    body: record.body,
  }));
  return [
    `Writable kinds of the store:\n${kinds.map(renderKind).join('\n')}\n`,
    `<context>\n${JSON.stringify(records, null, 2)}\n</context>\n`,
    `<items>\n${JSON.stringify(keepNewestText(group, maxChars), null, 2)}\n</items>`,
  ].join('\n');
}

// region | Helpers

/** Keeps the newest items whose text fits `maxChars`, cutting the oldest kept item's text, in their original order. */
function keepNewestText(group: Group, maxChars: number) {
  const kept = [];
  let used = 0;
  for (const item of group.items.toReversed()) {
    const room = maxChars - used;
    if (room <= 0) break;
    kept.push({
      id: item.id,
      time: item.time,
      sender: item.sender,
      labels: item.labels,
      text: item.text.slice(0, room),
    });
    used += item.text.length;
  }
  return kept.toReversed();
}

/** Renders a writable kind as a list line with its guidance, when it has one. */
function renderKind(kind: WritableKind): string {
  const name = kind.kind === undefined ? kind.recordType : `${kind.recordType}/${kind.kind}`;
  return kind.guidance === undefined ? `- ${name}` : `- ${name}: ${kind.guidance}`;
}

// endregion | Helpers
