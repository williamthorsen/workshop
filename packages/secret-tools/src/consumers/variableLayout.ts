import { isRecord } from '@williamthorsen/toolbelt.objects';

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

/**
 * Reads the entries of the variable `name` from what `vercel env ls --json` printed, returning `undefined` for output
 * that is not JSON or does not have a list of variables.
 */
export function parseVariableEntries(stdout: string, name: string): VariableEntry[] | undefined {
  const data = parseJson(stdout);
  const envs = isRecord(data) ? data['envs'] : undefined;
  if (!Array.isArray(envs)) return undefined;

  return envs
    .filter(isListedVariable)
    .filter((entry) => entry.key === name)
    .map((entry) => ({
      createdAt: entry.createdAt,
      gitBranch: typeof entry.gitBranch === 'string' ? entry.gitBranch : undefined,
      targets: entry.target,
      updatedAt: entry.updatedAt,
    }));
}

/** One entry of a variable: the environments and the Git branch for which it holds a value, and when it changed. */
export interface VariableEntry {
  readonly createdAt: number;
  readonly gitBranch: string | undefined;
  readonly targets: readonly string[];
  readonly updatedAt: number;
}

/** The variable that a check concerns, and the Vercel project and team that hold it. */
export interface VariableTarget {
  readonly name: string;
  readonly project: string;
  readonly scope: string;
}

// region | Helpers

/** The environments that a push writes, in the order that `vercel` lists them. */
const WRITTEN_TARGETS: readonly string[] = ['production', 'preview'];

/** Describes entries by their environments and Git branches, such as `entries for [production] and [preview]`. */
function describeEntries(entries: readonly VariableEntry[]): string {
  if (entries.length === 0) return 'no entry for Production or Preview';

  const labels = entries.map(
    ({ gitBranch, targets }) => `[${targets.join(', ')}]${gitBranch === undefined ? '' : ` on branch ${gitBranch}`}`,
  );
  return `${entries.length === 1 ? 'an entry' : 'entries'} for ${labels.join(' and ')}`;
}

/** Reports whether a listed variable has the fields that the entry lookup reads. */
function isListedVariable(
  entry: unknown,
): entry is { createdAt: number; gitBranch?: unknown; key: string; target: string[]; updatedAt: number } {
  return (
    isRecord(entry) &&
    typeof entry['key'] === 'string' &&
    typeof entry['createdAt'] === 'number' &&
    typeof entry['updatedAt'] === 'number' &&
    Array.isArray(entry['target']) &&
    entry['target'].every((target) => typeof target === 'string')
  );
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
  const removals = entries.flatMap(({ gitBranch, targets }) =>
    targets
      .filter((environment) => WRITTEN_TARGETS.includes(environment))
      .map(
        (environment) =>
          `vercel env rm ${name} --environment ${environment}` +
          `${gitBranch === undefined ? '' : ` --git-branch ${gitBranch}`} --project ${project} --scope ${scope}`,
      ),
  );
  return [...new Set(removals)];
}

/** Parses `vercel`'s JSON output, returning `undefined` for unparsable output. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// endregion | Helpers
