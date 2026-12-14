import { quoteJqlValue } from './quoteJqlValue.ts';

/**
 * The states by which `issue list` selects work items, named as `gh issue list` names them.
 *
 * @internal
 */
export const ISSUE_STATES = ['all', 'closed', 'open'] as const;

export type IssueState = (typeof ISSUE_STATES)[number];

/** The predicates of a listing, each of which contributes at most one clause. */
export interface IssueListQuery {
  readonly projectKey: string;
  /** The predicate that holds the listing to a repo's work items, absent when the listing is not held to a repo. */
  readonly repo?: RepoPredicate | undefined;
  readonly state: IssueState;
}

/** Selects a repo's work items by key, by the project's repo field, or by either, and never by neither. */
export interface RepoPredicate {
  /** The custom field, of the form `customfield_{digits}`, that names the repo, absent when none is searched. */
  readonly field?: RepoFieldMatch | undefined;
  readonly keys: readonly string[];
}

/**
 * Matches a repo in a custom field through the operator that the field supports: `in` against every value at once,
 * and `=` or `~` against each value in turn.
 */
export interface RepoFieldMatch {
  readonly fieldId: string;
  readonly operator: '=' | '~' | 'in';
  /** The values to match, at least one. */
  readonly values: readonly string[];
}

/** Builds each predicate's clause, or `undefined` when the predicate does not restrict the listing. */
const CLAUSE_BUILDERS: ReadonlyArray<(query: IssueListQuery) => string | undefined> = [
  ({ projectKey }) => `project = ${quoteJqlValue(projectKey)}`,
  ({ state }) => STATE_CLAUSES[state],
  ({ repo }) => (repo === undefined ? undefined : composeRepoClause(repo)),
];

const STATE_CLAUSES: Readonly<Record<IssueState, string | undefined>> = {
  all: undefined,
  closed: 'statusCategory = Done',
  open: 'statusCategory != Done',
};

/**
 * Composes the JQL for a listing, joining each predicate's clause and ordering the newest work items first.
 *
 * @internal
 */
export function composeIssueListJql(query: IssueListQuery): string {
  if (query.repo !== undefined && query.repo.keys.length === 0 && query.repo.field === undefined) {
    throw new RangeError('A listing held to a repo names at least one key or a field to search.');
  }

  const clauses = CLAUSE_BUILDERS.flatMap((build) => build(query) ?? []);

  return `${clauses.join(' AND ')} ORDER BY created DESC`;
}

// region | Helpers

/** ORs the key clause and the field clause, parenthesizing them when there are both. */
function composeRepoClause({ field, keys }: RepoPredicate): string {
  const clauses: string[] = [];
  if (keys.length > 0) clauses.push(`key in (${keys.map((key) => quoteJqlValue(key)).join(', ')})`);
  if (field !== undefined) clauses.push(composeFieldClause(field));

  return joinAlternatives(clauses);
}

/** Composes the clause that matches the field's values, ORing one comparison per value unless the operator is `in`. */
function composeFieldClause({ fieldId, operator, values }: RepoFieldMatch): string {
  const field = `cf[${fieldId.slice('customfield_'.length)}]`;
  if (operator === 'in') return `${field} in (${values.map((value) => quoteJqlValue(value)).join(', ')})`;

  return joinAlternatives(values.map((value) => `${field} ${operator} ${quoteJqlValue(value)}`));
}

/** ORs clauses, parenthesizing them when there are several. */
function joinAlternatives(clauses: readonly string[]): string {
  return clauses.length === 1 ? clauses.join('') : `(${clauses.join(' OR ')})`;
}

// endregion | Helpers
