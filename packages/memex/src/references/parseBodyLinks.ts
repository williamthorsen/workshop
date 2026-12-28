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
  /** The text before any `#` and `|`. */
  readonly target: string;
  readonly heading?: string;
  readonly label?: string;
  readonly isEmbed: boolean;
  /** The target as a reference, or `undefined` when the target is not a filename stem. */
  readonly reference?: StemReference;
}

const FENCE_PATTERN = /^ {0,3}(`{3,}|~{3,})/;
const LINK_PATTERN = /(!?)\[\[([^[\]\n]+)\]\]/g;

/**
 * Returns the body links of a record's body, skipping fenced code and code spans. An embed whose target is not a
 * reference, such as the name of an image, is not a link and is omitted.
 */
export function parseBodyLinks(body: string): BodyLink[] {
  const links: BodyLink[] = [];
  let openFence: string | undefined;
  let lineStart = 0;
  for (const [index, line] of body.split('\n').entries()) {
    const offset = lineStart;
    lineStart += line.length + 1;
    const fence = FENCE_PATTERN.exec(line)?.[1];
    if (openFence !== undefined) {
      if (fence !== undefined && fence[0] === openFence[0] && fence.length >= openFence.length) openFence = undefined;
      continue;
    }
    if (fence !== undefined) {
      openFence = fence;
      continue;
    }
    for (const match of maskCodeSpans(line).matchAll(LINK_PATTERN)) {
      const start = offset + match.index;
      const span = { line: index + 1, start, end: start + match[0].length };
      const link = readLink(match[2] ?? '', match[1] === '!', span);
      if (link !== undefined) links.push(link);
    }
  }
  return links;
}

// region | Helpers

function maskCodeSpans(line: string): string {
  return line.replaceAll(/(`+)(.+?)\1(?!`)/g, (span) => ' '.repeat(span.length));
}

function readLink(
  raw: string,
  isEmbed: boolean,
  span: { line: number; start: number; end: number },
): BodyLink | undefined {
  const labelSeparator = raw.indexOf('|');
  const destination = labelSeparator === -1 ? raw : raw.slice(0, labelSeparator);
  const label = labelSeparator === -1 ? undefined : raw.slice(labelSeparator + 1);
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
