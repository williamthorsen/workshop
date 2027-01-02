import { parseReference, type StemReference } from './parseReference.ts';

/** A body link in double brackets, with its target read as a reference when it is one. */
export interface BodyLink {
  /** The text between the brackets. */
  readonly raw: string;
  /** The 1-based line on which the link starts. */
  readonly line: number;
  /** The offset in the body of the link's first character, the `[` of `[[` or the `!` of an embed. */
  readonly start: number;
  /** The offset in the body just past the link's closing `]]`. */
  readonly end: number;
  /** The text before any `#` and the label separator, `|` or the `\|` that a table cell requires. */
  readonly target: string;
  readonly heading?: string;
  readonly label?: string;
  readonly isEmbed: boolean;
  /** Whether the link is on a row of a GFM table, in which a bare `|` would end the cell. */
  readonly isInTable: boolean;
  /** The target as a reference, or `undefined` when the target is not a filename stem. */
  readonly reference?: StemReference;
}

const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})/;
const LINK_PATTERN = /(!?)\[\[([^[\]\n]+)\]\]/g;
const TABLE_DELIMITER_PATTERN = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const BLOCKQUOTE_MARKER_PATTERN = /^ {0,3}(?:> ?)*/;

/**
 * Returns the body links of a record's body, skipping fenced code and code spans. An embed whose target is not a
 * reference, such as the name of an image, is not a link and is omitted.
 */
export function parseBodyLinks(body: string): BodyLink[] {
  const links: BodyLink[] = [];
  const lines = body.split('\n');
  const unfenced = findUnfencedLines(lines);
  const tableRows = findTableRows(lines, unfenced);
  let lineStart = 0;
  for (const [index, line] of lines.entries()) {
    const offset = lineStart;
    lineStart += line.length + 1;
    if (!unfenced.has(index)) continue;
    for (const match of maskCodeSpans(line).matchAll(LINK_PATTERN)) {
      const start = offset + match.index;
      const span = { line: index + 1, start, end: start + match[0].length, isInTable: tableRows.has(index) };
      const link = readLink(match[2] ?? '', match[1] === '!', span);
      if (link !== undefined) links.push(link);
    }
  }
  return links;
}

// region | Helpers

/** Finds the first label separator: a `|`, or `\|`, the form of a `|` escaped in a table cell. */
function findLabelSeparator(raw: string): { index: number; length: number } | undefined {
  const index = raw.indexOf('|');
  if (index === -1) return undefined;
  return index > 0 && raw[index - 1] === '\\' ? { index: index - 1, length: 2 } : { index, length: 1 };
}

/**
 * Returns the indexes of the rows of GFM tables: each header, its delimiter row, and the lines up to a blank one. A
 * table in a blockquote or a callout counts, because each line is read without its `>` markers.
 */
function findTableRows(lines: readonly string[], unfenced: ReadonlySet<number>): Set<number> {
  const rows = new Set<number>();
  const contents = lines.map((line) => line.replace(BLOCKQUOTE_MARKER_PATTERN, ''));
  for (const [index, line] of contents.entries()) {
    const header = index - 1;
    const isDelimiter = line.includes('|') && TABLE_DELIMITER_PATTERN.test(line);
    if (!isDelimiter || rows.has(index) || !unfenced.has(index) || !unfenced.has(header)) continue;
    if (!contents[header]?.includes('|')) continue;
    for (let row = header; row < contents.length && unfenced.has(row) && contents[row]?.trim() !== ''; row += 1) {
      rows.add(row);
    }
  }
  return rows;
}

/** Returns the indexes of the lines outside fenced code, a fence's own lines excluded. */
function findUnfencedLines(lines: readonly string[]): Set<number> {
  const unfenced = new Set<number>();
  let openFence: string | undefined;
  for (const [index, line] of lines.entries()) {
    const fence = FENCE_PATTERN.exec(line)?.[1];
    if (openFence !== undefined) {
      if (fence !== undefined && fence[0] === openFence[0] && fence.length >= openFence.length) openFence = undefined;
    } else if (fence === undefined) {
      unfenced.add(index);
    } else {
      openFence = fence;
    }
  }
  return unfenced;
}

/** Blanks each code span of a line, keeping its length so that offsets stay true. */
function maskCodeSpans(line: string): string {
  return line.replaceAll(/(`+)(.+?)\1(?!`)/g, (span) => ' '.repeat(span.length));
}

/** Reads the text between a link's brackets into its target, heading, label, and reference. */
function readLink(
  raw: string,
  isEmbed: boolean,
  span: { line: number; start: number; end: number; isInTable: boolean },
): BodyLink | undefined {
  const separator = findLabelSeparator(raw);
  const destination = separator === undefined ? raw : raw.slice(0, separator.index);
  const label = separator === undefined ? undefined : raw.slice(separator.index + separator.length);
  const headingSeparator = destination.indexOf('#');
  const target = (headingSeparator === -1 ? destination : destination.slice(0, headingSeparator)).trim();
  const heading = headingSeparator === -1 ? undefined : destination.slice(headingSeparator + 1).trim();
  const parsed = parseReference(target);
  const reference = parsed?.form === 'stem' ? parsed : undefined;
  if (isEmbed && reference === undefined) return undefined;
  return {
    raw,
    ...span,
    target,
    isEmbed,
    ...(heading !== undefined && { heading }),
    ...(label !== undefined && { label }),
    ...(reference !== undefined && { reference }),
  };
}

// endregion | Helpers
