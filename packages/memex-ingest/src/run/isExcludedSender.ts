/**
 * Reports whether a sender matches one of the patterns: an address, or `@` and a domain, which matches that domain
 * and not its subdomains. The match is on the address part of a sender such as `Ann <ann@example.com>`, ignoring case.
 */
export function isExcludedSender(sender: string, patterns: readonly string[]): boolean {
  const address = readAddress(sender).toLowerCase();
  return patterns.some((pattern) => {
    const lowered = pattern.toLowerCase();
    return lowered.startsWith('@') ? address.endsWith(lowered) : address === lowered;
  });
}

// region | Helpers

/** Returns the address inside the last angle brackets of a sender, or the whole sender without them. */
function readAddress(sender: string): string {
  const match = /<([^<>]*)>\s*$/.exec(sender);
  return (match?.[1] ?? sender).trim();
}

// endregion | Helpers
