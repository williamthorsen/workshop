/** Reports whether any of an item's labels matches one of the patterns, ignoring case. */
export function isExcludedLabel(labels: readonly string[], patterns: readonly string[]): boolean {
  const excluded = new Set(patterns.map((pattern) => pattern.toLowerCase()));
  return labels.some((label) => excluded.has(label.toLowerCase()));
}
