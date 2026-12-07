import type { IndexEntry, Runtime } from './index-schema.ts';

/**
 * Ranks index entries against a query by IDF-weighted term matching over their names, export names, descriptions, and
 * export descriptions, or returns the reason that the query cannot be searched. Each hit names the query words that it
 * matched, and a hit that matches fewer than half of them is weak.
 */
export function searchIndex(
  entries: readonly IndexEntry[],
  query: string,
  options: SearchOptions,
): SearchOutcome | string {
  const words = splitQueryWords(query);
  if (words.length === 0) return `the query "${query}" contains no searchable word`;
  const queryTokens = [...new Set(words.flatMap((word) => word.tokens))];

  const documents = entries.map((entry) => ({ entry, fields: buildFields(entry) }));
  const frequencies = countDocumentFrequencies(documents.map((document) => document.fields));

  const hits: SearchHit[] = [];
  for (const { entry, fields } of documents) {
    if (options.kind !== undefined && entry.kind !== options.kind) continue;
    if (options.runtime !== undefined && entry.runtime !== options.runtime && entry.runtime !== 'universal') continue;

    const matchedTokens = new Set<string>();
    let score = 0;
    for (const token of queryTokens) {
      const weight = scoreToken(fields, token);
      if (weight === 0) continue;
      matchedTokens.add(token);
      score += weight * Math.log(1 + documents.length / (1 + (frequencies.get(token) ?? 0)));
    }
    if (matchedTokens.size === 0) continue;

    const matchedWords = words
      .filter((word) => word.tokens.some((token) => matchedTokens.has(token)))
      .map((word) => word.text);
    hits.push({
      entry,
      isWeak: matchedWords.length * 2 < words.length,
      location: formatLocation(entry),
      matchedExports: entry.exports
        .filter((fact) => fact.kind !== 'type' && tokenize(fact.name).some((token) => matchedTokens.has(token)))
        .map((fact) => fact.name),
      matchedWords,
      score: score * (matchedTokens.size / queryTokens.length),
    });
  }

  hits.sort(compareHits);
  const shown = hits.slice(0, options.limit);
  return {
    hasStrongMatch: shown.some((hit) => !hit.isWeak),
    hits: shown,
    words: words.map((word) => word.text),
  };
}

/** Formats where an entry is found: `name@version` for a package, `repository:path@commit` for a candidate. */
export function formatLocation(entry: IndexEntry): string {
  return entry.kind === 'package'
    ? `${entry.name}@${entry.version}`
    : `${entry.source.repository}:${entry.source.path}@${entry.source.commit.slice(0, 7)}`;
}

/** One ranked entry and what it matched. */
export interface SearchHit {
  entry: IndexEntry;
  /** Whether the entry matches fewer than half of the query words. */
  isWeak: boolean;
  location: string;
  /** The names of the entry's value exports that contain a query word. */
  matchedExports: string[];
  /** The query words, as typed, that the entry matches. */
  matchedWords: string[];
  score: number;
}

/** The filters and the cap of a search. */
export interface SearchOptions {
  kind?: IndexEntry['kind'] | undefined;
  limit: number;
  /** Keeps the entries of this runtime and the `universal` ones. */
  runtime?: Runtime | undefined;
}

/** The ranked hits of a search, capped at its limit, and the query words that it searched for. */
export interface SearchOutcome {
  /** Whether any of the hits within the limit is not weak. */
  hasStrongMatch: boolean;
  hits: SearchHit[];
  words: string[];
}

// region | Helpers

/** An entry's tokens per field, each field scored with its own weight. */
interface EntryFields {
  description: string[];
  exportDescriptions: string[];
  exportNames: string[];
  name: string[];
}

/** A word of the query as typed, with the tokens that it normalizes to. */
interface QueryWord {
  text: string;
  tokens: string[];
}

/** The weight of a match in each field, before it is damped by the field's length. */
const FIELD_WEIGHTS: ReadonlyArray<readonly [keyof EntryFields, number]> = [
  ['description', 2],
  ['exportDescriptions', 1],
  ['exportNames', 4],
  ['name', 4],
];

const STOPWORDS = new Set(
  'a an the of to for in on with without and or is are it that this from by as into be can if its not'.split(' '),
);

/** Tokenizes the fields of an entry that a search scores; a type export counts only through its description. */
function buildFields(entry: IndexEntry): EntryFields {
  return {
    description: tokenize(entry.description),
    exportDescriptions: entry.exports.flatMap((fact) => tokenize(fact.description)),
    exportNames: entry.exports.filter((fact) => fact.kind !== 'type').flatMap((fact) => tokenize(fact.name)),
    name: tokenize(entry.name.replace(/^@[^/]+\//, '')),
  };
}

/** Orders hits by score, highest first, then by name and location. */
function compareHits(left: SearchHit, right: SearchHit): number {
  if (left.score !== right.score) return right.score - left.score;
  return compareText(left.entry.name, right.entry.name) || compareText(left.location, right.location);
}

/** Compares two strings by code unit, so that the order does not depend on the locale. */
function compareText(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}

/** Counts, for each token, the entries in which any field contains it. */
function countDocumentFrequencies(documents: readonly EntryFields[]): Map<string, number> {
  const frequencies = new Map<string, number>();
  for (const fields of documents) {
    const tokens = new Set<string>(FIELD_WEIGHTS.flatMap(([field]) => fields[field]));
    for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
  }
  return frequencies;
}

/** Returns the best weight with which any field contains a token, damped by that field's length, or 0. */
function scoreToken(fields: EntryFields, token: string): number {
  let best = 0;
  for (const [field, weight] of FIELD_WEIGHTS) {
    const tokens = fields[field];
    if (tokens.includes(token)) best = Math.max(best, weight / Math.sqrt(1 + tokens.length / 8));
  }
  return best;
}

/** Splits a query into its distinct whitespace-separated words that yield a token, trimmed of edge punctuation. */
function splitQueryWords(query: string): QueryWord[] {
  const words = new Map<string, QueryWord>();
  for (const raw of query.split(/\s+/)) {
    const text = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, '');
    const tokens = tokenize(text);
    const key = text.toLowerCase();
    if (tokens.length > 0 && !words.has(key)) words.set(key, { text, tokens });
  }
  return words.values().toArray();
}

/**
 * Reduces a word to its match stem: `-ies` to `-y`, then without a plural or verb ending, a final `e`, or a doubled
 * last letter, so that `parse`, `parses`, and `parsed` share one stem.
 */
function stem(word: string): string {
  return word
    .replace(/ies$/, 'y')
    .replace(/(ing|ed|es|s)$/, '')
    .replace(/e$/, '')
    .replace(/(.)\1$/, '$1');
}

/** Splits text into stemmed lowercase words at camel-case boundaries and non-alphanumerics, without stopwords. */
function tokenize(text: string | undefined): string[] {
  return (text ?? '')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 1 && !STOPWORDS.has(word))
    .map(stem);
}

// endregion | Helpers
