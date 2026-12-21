import { describeError } from '@williamthorsen/toolbelt.errors';
import { isRecord } from '@williamthorsen/toolbelt.objects';

/** One adoption of a run's image, which `kept.json` lists. */
export interface KeptEntry {
  /** The image's file name inside the run directory. */
  readonly file: string;
  /** When the image was kept, in ISO 8601. */
  readonly keptAt: string;
  /** The absolute path of the spec written beside the copy. */
  readonly spec: string;
  /** The absolute path of the copy. */
  readonly to: string;
}

/** The outcome of parsing `kept.json`: its entries, or every problem found. */
export type KeptListResult = { ok: true; kept: readonly KeptEntry[] } | { ok: false; problems: readonly string[] };

/** The outcome of updating `kept.json`: its new text, or every problem found in the existing file. */
export type KeptRecordResult = { ok: true; text: string } | { ok: false; problems: readonly string[] };

/** Parses the JSON `text` of a `kept.json`, reporting each invalid entry by its path. */
export function parseKeptRecord(text: string): KeptListResult {
  let document: unknown;
  try {
    document = JSON.parse(text);
  } catch (error) {
    return { ok: false, problems: [`not valid JSON: ${describeError(error)}`] };
  }
  const items = isRecord(document) ? document['kept'] : undefined;
  if (!Array.isArray(items)) return { ok: false, problems: ['kept: must be a list'] };

  const problems: string[] = [];
  const kept: KeptEntry[] = [];
  for (const [index, item] of items.entries()) {
    const entry = readEntry(item);
    if (entry === undefined) problems.push(`kept[${index}]: must be an object with string file, keptAt, spec, and to`);
    else kept.push(entry);
  }
  return problems.length > 0 ? { ok: false, problems } : { ok: true, kept };
}

/**
 * Returns the text of `kept.json` with `entry` appended to the existing `text`, or to an empty list when the file
 * does not exist yet. An existing file that does not parse is refused rather than replaced.
 */
export function updateKeptRecord(text: string | undefined, entry: KeptEntry): KeptRecordResult {
  if (text === undefined) return { ok: true, text: serializeKept([entry]) };
  const existing = parseKeptRecord(text);
  if (!existing.ok) return existing;
  return { ok: true, text: serializeKept([...existing.kept, entry]) };
}

// region | Helpers

/** Validates one entry, returning `undefined` when a field is absent or not a string. */
function readEntry(item: unknown): KeptEntry | undefined {
  if (!isRecord(item)) return undefined;
  const { file, keptAt, spec, to } = item;
  if (typeof file !== 'string' || typeof keptAt !== 'string' || typeof spec !== 'string' || typeof to !== 'string') {
    return undefined;
  }
  return { file, keptAt, spec, to };
}

/** Serializes the entries as the `kept.json` document, ending in a newline. */
function serializeKept(kept: readonly KeptEntry[]): string {
  return `${JSON.stringify({ kept }, null, 2)}\n`;
}

// endregion | Helpers
