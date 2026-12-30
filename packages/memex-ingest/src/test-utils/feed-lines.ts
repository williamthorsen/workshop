/** Returns a feed item line with valid defaults that the given members replace. */
export function buildFeedItem(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    source: 'mail',
    id: 'm1',
    group: 't1',
    time: '2026-12-02T10:00:00Z',
    sender: 'Ann <ann@example.com>',
    labels: [],
    text: 'Hello',
    ...overrides,
  };
}

/** Renders values as the lines of a JSON Lines feed. */
export function renderFeed(lines: readonly unknown[]): string {
  return lines.map((line) => `${JSON.stringify(line)}\n`).join('');
}
