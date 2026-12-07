import type { ImportProblem } from './candidates.ts';

/** Returns the exit status of a compile: 1 when a repository could not be read. */
export function deriveCompileStatus(result: CompileResult): number {
  return result.repositories.some((outcome) => outcome.status === 'failed') ? 1 : 0;
}

/** What a `portable compile` run found and did. Its JSON form is the output of `portable compile --json`. */
export interface CompileResult {
  /** The index file, as given. */
  index: string;
  /** Whether the new index differs from the existing one. */
  isChanged: boolean;
  isWrite: boolean;
  isWritten: boolean;
  /** Imports, in the repositories read in this run, of a development dependency or of an undeclared package. */
  problems: ImportProblem[];
  /** One outcome per registered repository and per repository that left the registry, by repository. */
  repositories: RepositoryOutcome[];
  /** The registry entries without a `repo`, which the compile does not read. */
  unreadEntries: string[];
  /** Problems with the existing index, which the compile then treats as absent. */
  warnings: string[];
}

/**
 * What a compile did with one repository. `added`, `removed`, and `changed` name the entries that differ from the
 * existing index. A `failed` repository keeps its existing entries and commit; `reason` says why it was not read.
 */
export interface RepositoryOutcome {
  added: string[];
  changed: string[];
  commit?: string;
  previousCommit?: string;
  reason?: string;
  removed: string[];
  repository: string;
  status: 'added' | 'changed' | 'failed' | 'removed' | 'unchanged';
}
