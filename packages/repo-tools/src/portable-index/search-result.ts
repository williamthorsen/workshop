import type { IndexEntry, Runtime } from './index-schema.ts';

/** The result that `portable search --json` prints. */
export interface SearchResult {
  /** Whether any result, the ones beyond `--limit` included, matches at least half of the query words. */
  hasStrongMatch: boolean;
  query: string;
  results: SearchResultItem[];
  /** The query words that the search counted, as typed. */
  words: string[];
}

/** One ranked entry of a search. */
export interface SearchResultItem {
  description?: string;
  /** Whether the entry matches fewer than half of the query words. */
  isWeak: boolean;
  kind: IndexEntry['kind'];
  /** `name@version` for a package, which is what to install; `repository:path@commit` for a candidate, what to read. */
  location: string;
  matchedExports: string[];
  matchedWords: string[];
  name: string;
  runtime: Runtime;
  score: number;
  version?: string;
}

/** The result that `portable show --json` prints: one record of the index. */
export interface ShowResult {
  entry: IndexEntry;
}
