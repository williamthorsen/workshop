/** Returns the address inside the last angle brackets of a sender, or the whole sender without them. */
export function readAddress(sender: string): string {
  const match = /<([^<>]*)>\s*$/.exec(sender);
  return (match?.[1] ?? sender).trim();
}
