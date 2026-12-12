import { type Document, isMap, isScalar, isSeq, parseDocument, type YAMLMap } from 'yaml';

/** The text of a registry without entries. */
export const EMPTY_REGISTRY_TEXT = 'repos:\n';

/** The typed fields of an entry. */
export interface EntryFields {
  formerPaths: string[];
  name: string | undefined;
  path: string | undefined;
  prefix: string | undefined;
  repo: string | undefined;
  runner: string | undefined;
  stack: string[];
  tags: string[];
  visibility: string | undefined;
}

/** A GitHub repo that the registry keeps out of the `unregistered` report on purpose, and why. */
export interface ExemptRepo {
  reason: string;
  /** The repo's `owner/name` path, as the tier that supplies the exemption writes it. */
  repo: string;
}

/** The entries and exemptions of one tier and its document, before the merge. */
export interface ParsedTier {
  document: Document;
  entries: TierEntry[];
  exempt: ExemptRepo[];
}

/** Parses the text of one tier, or returns a message naming why its content is not a registry. */
export function parseTier(text: string): ParsedTier | string {
  const document = parseDocument(text);
  if (document.errors.length > 0) return document.errors[0]?.message ?? 'invalid YAML';

  const exempt = readExempt(document.get('exempt', true));
  if (typeof exempt === 'string') return exempt;

  const repos = document.get('repos', true);
  if (repos === undefined || (isScalar(repos) && repos.value === null)) return { document, entries: [], exempt };
  if (!isSeq(repos)) return "'repos' is not a list";

  const entries: TierEntry[] = [];
  for (const [index, item] of repos.items.entries()) {
    if (!isMap(item)) return `entry ${index + 1} is not a mapping`;
    const fields = readEntry(item);
    if (typeof fields === 'string') return `entry ${index + 1}: ${fields}`;
    entries.push({ fields, node: item });
  }
  return { document, entries, exempt };
}

/** Returns the name of a map key: A parsed key is a `Scalar`, and a key added by `set` is the bare string. */
export function readKey(key: unknown): unknown {
  return isScalar(key) ? key.value : key;
}

/** One entry of a single tier, with the node from which it was read. */
export interface TierEntry {
  fields: EntryFields;
  node: YAMLMap;
}

// region | Helpers

/** Reads the typed fields of one entry, or returns a message naming the first field that is malformed. */
function readEntry(node: YAMLMap): EntryFields | string {
  const problems: string[] = [];
  const fields: EntryFields = {
    formerPaths: readStringList('formerPaths'),
    name: readString('name'),
    path: readString('path'),
    prefix: readPrefix(),
    repo: readString('repo'),
    runner: readString('runner'),
    stack: readStringList('stack'),
    tags: readStringList('tags'),
    visibility: readString('visibility'),
  };
  return problems[0] ?? fields;

  /** Returns the optional `prefix`, recording a problem when it is empty or contains whitespace or a period. */
  function readPrefix(): string | undefined {
    const value = readString('prefix');
    if (value !== undefined && (value === '' || /[\s.]/.test(value))) {
      problems.push(`'prefix' must be a non-empty string without whitespace or a period`);
      return undefined;
    }
    return value;
  }

  /** Returns an optional string field, recording a problem when it is present and not a string. */
  function readString(key: string): string | undefined {
    const value: unknown = node.get(key);
    if (value === undefined || value === null) return undefined;
    if (typeof value === 'string') return value;
    problems.push(`'${key}' is not a string`);
    return undefined;
  }

  /** Returns an optional list of strings, recording a problem when it is present and not one. */
  function readStringList(key: string): string[] {
    const value: unknown = node.get(key, true);
    if (value === undefined || (isScalar(value) && value.value === null)) return [];
    const items: unknown[] = isSeq(value) ? value.items.map((item) => (isScalar(item) ? item.value : item)) : [value];
    if (!isSeq(value) || items.some((item) => typeof item !== 'string')) {
      problems.push(`'${key}' is not a list of strings`);
      return [];
    }
    return items.filter((item) => typeof item === 'string');
  }
}

/**
 * Reads the optional `exempt` map of `owner/name` paths to reasons, or returns a message naming the first problem: a
 * value that is not a map, a key that is not an `owner/name` path, a reason that is not a non-blank string, or two keys
 * equal regardless of case.
 */
function readExempt(node: unknown): ExemptRepo[] | string {
  if (node === undefined || (isScalar(node) && node.value === null)) return [];
  if (!isMap(node)) return "'exempt' is not a map of repos to reasons";
  const exempt: ExemptRepo[] = [];
  const seen = new Map<string, string>();
  for (const pair of node.items) {
    const repo = readKey(pair.key);
    if (typeof repo !== 'string' || !/^[^\s/]+\/[^\s/]+$/.test(repo)) {
      return `exempt: ${String(repo)} is not an owner/name path`;
    }
    const reason: unknown = isScalar(pair.value) ? pair.value.value : pair.value;
    if (typeof reason !== 'string' || reason.trim() === '') return `exempt: ${repo} does not state a reason`;
    const earlier = seen.get(repo.toLowerCase());
    if (earlier !== undefined) return `exempt: ${earlier} and ${repo} name the same repo`;
    seen.set(repo.toLowerCase(), repo);
    exempt.push({ reason, repo });
  }
  return exempt.toSorted((left, right) => left.repo.localeCompare(right.repo));
}

// endregion | Helpers
