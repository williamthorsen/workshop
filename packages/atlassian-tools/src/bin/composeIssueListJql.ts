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
  /** The keys to which the listing is held, absent when it is not held to any. It is never empty. */
  readonly keys?: readonly string[] | undefined;
  readonly projectKey: string;
  readonly state: IssueState;
}

/** Builds each predicate's clause, or `undefined` when the predicate does not restrict the listing. */
const CLAUSE_BUILDERS: ReadonlyArray<(query: IssueListQuery) => string | undefined> = [
  ({ projectKey }) => `project = ${quoteJqlValue(projectKey)}`,
  ({ state }) => STATE_CLAUSES[state],
  ({ keys }) => (keys === undefined ? undefined : `key in (${keys.map((key) => quoteJqlValue(key)).join(', ')})`),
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
  if (query.keys?.length === 0) throw new RangeError('A listing held to keys names at least one key.');

  const clauses = CLAUSE_BUILDERS.flatMap((build) => build(query) ?? []);

  return `${clauses.join(' AND ')} ORDER BY created DESC`;
}
