import type { VariableEntry } from '../clients/vercel/createVercelClient.ts';

// The environments that `provision-sender` writes, in the order that `vercel` lists them.
const WRITTEN_TARGETS = ['production', 'preview'];

/**
 * Returns why one write for Production and Preview could not replace every value of a variable that those
 * environments read, or `undefined` when it can: The variable must have no such entry, or exactly one, for both
 * environments alone and every Git branch. `vercel env add --force` overwrites only one entry, so a value in another
 * entry would survive the write.
 */
export function findLayoutProblem(entries: readonly VariableEntry[], target: VariableTarget): string | undefined {
  const relevant = entries.filter(isRead);
  const [entry] = relevant;
  if (entry === undefined || (relevant.length === 1 && isSingleWriteEntry(entry))) return undefined;

  return (
    `${target.name} in ${target.project} has ${describeEntries(relevant)}, which one write for Production and ` +
    `Preview cannot replace; remove them with ${listRemovals(relevant, target).join(' and ')}, ` +
    'then run the command again'
  );
}

/**
 * Returns why the entries of a variable after a write do not show that the write replaced its value, or
 * `undefined` when they do: one entry for Production and Preview, whose update time differs from the time that it
 * had before the write.
 */
export function findStaleEntryProblem(
  entries: readonly VariableEntry[],
  updatedAtBefore: number | undefined,
  target: VariableTarget,
): string | undefined {
  const relevant = entries.filter(isRead);
  const [entry] = relevant;
  if (
    entry !== undefined &&
    relevant.length === 1 &&
    isSingleWriteEntry(entry) &&
    entry.updatedAt !== updatedAtBefore
  ) {
    return undefined;
  }

  return (
    `could not confirm that ${target.name} in ${target.project} holds the new value: vercel env ls lists ` +
    describeEntries(relevant)
  );
}

/** The variable that a check concerns, and the Vercel project and team that hold it. */
export interface VariableTarget {
  readonly name: string;
  readonly project: string;
  readonly scope: string | undefined;
}

// region | Helpers

/** Describes entries by their environments and Git branches, such as `entries for [production] and [preview]`. */
function describeEntries(entries: readonly VariableEntry[]): string {
  if (entries.length === 0) return 'no entry for Production or Preview';

  const labels = entries.map(
    ({ gitBranch, targets }) => `[${targets.join(', ')}]${gitBranch === undefined ? '' : ` on branch ${gitBranch}`}`,
  );
  return `${entries.length === 1 ? 'an entry' : 'entries'} for ${labels.join(' and ')}`;
}

/** Reports whether an entry holds a value that Production or Preview reads. */
function isRead(entry: VariableEntry): boolean {
  return entry.targets.some((target) => WRITTEN_TARGETS.includes(target));
}

/** Reports whether an entry is the one entry that a write for Production and Preview replaces. */
function isSingleWriteEntry({ gitBranch, targets }: VariableEntry): boolean {
  return gitBranch === undefined && targets.length === 2 && WRITTEN_TARGETS.every((target) => targets.includes(target));
}

/** Returns the `vercel env rm` commands that remove the Production and Preview values of the entries. */
function listRemovals(entries: readonly VariableEntry[], { name, project, scope }: VariableTarget): string[] {
  const scopeArgs = scope === undefined ? '' : ` --scope ${scope}`;
  const removals = entries.flatMap(({ gitBranch, targets }) =>
    targets
      .filter((environment) => WRITTEN_TARGETS.includes(environment))
      .map(
        (environment) =>
          `vercel env rm ${name} --environment ${environment}` +
          `${gitBranch === undefined ? '' : ` --git-branch ${gitBranch}`} --project ${project}${scopeArgs}`,
      ),
  );
  return [...new Set(removals)];
}

// endregion | Helpers
