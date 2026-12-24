/** Adds an entry to the comma-separated entries that an item records as pending revocation, keeping earlier ones. */
export function addPendingRevocation(recorded: string | undefined, entry: string): string {
  return [...parsePendingRevocation(recorded).filter((existing) => existing !== entry), entry].join(',');
}

/** Removes an entry from the comma-separated entries that an item records as pending revocation, keeping the rest. */
export function removePendingRevocation(recorded: string | undefined, entry: string): string {
  return parsePendingRevocation(recorded)
    .filter((existing) => existing !== entry)
    .join(',');
}

/** Returns the entries of an item's `pending revocation` field, in the order recorded, without empty ones. */
export function parsePendingRevocation(recorded: string | undefined): string[] {
  return (recorded ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
}
