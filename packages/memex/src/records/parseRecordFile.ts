import { type Document, isMap, parseDocument } from 'yaml';

/** A record file read into its frontmatter document, its fields, and its body. */
export interface ParsedRecordFile {
  readonly ok: true;
  /** The frontmatter as a YAML document, which keeps its comments and key order for an edit. */
  readonly document: Document;
  readonly fields: Record<string, unknown>;
  readonly body: string;
}

/** A record file that cannot be read as a record. */
export interface UnreadableRecordFile {
  readonly ok: false;
  readonly message: string;
}

const DELIMITER = '---';

/**
 * Reads a record file. The frontmatter counts only when the file opens with a `---` line, and it must be closed by
 * another and hold a YAML mapping. The body is everything below the closing delimiter, less the one blank line that
 * separates it from the frontmatter. YAML is read with the core schema, so a date stays a string.
 */
export function parseRecordFile(content: string): ParsedRecordFile | UnreadableRecordFile {
  const lines = content.split('\n');
  if (lines[0]?.trimEnd() !== DELIMITER) return { ok: false, message: 'The file does not open with frontmatter.' };
  const closing = lines.findIndex((line, index) => index > 0 && line.trimEnd() === DELIMITER);
  if (closing === -1) return { ok: false, message: 'The frontmatter is not closed by a `---` line.' };
  const document = parseDocument(lines.slice(1, closing).join('\n'), { schema: 'core' });
  const firstError = document.errors[0];
  if (firstError !== undefined)
    return { ok: false, message: `The frontmatter is not valid YAML: ${firstError.message}` };
  if (!isMap(document.contents)) return { ok: false, message: 'The frontmatter is not a YAML mapping.' };
  const fields: unknown = document.toJS();
  if (!isRecord(fields)) return { ok: false, message: 'The frontmatter is not a YAML mapping.' };
  const rest = lines.slice(closing + 1).join('\n');
  return { ok: true, document, fields, body: rest.startsWith('\n') ? rest.slice(1) : rest };
}

export interface SerializeOptions {
  /** Writes the body as passed, without the trailing newline that is otherwise added to a body that lacks one. */
  readonly verbatim?: boolean;
}

/**
 * Writes a record file from a frontmatter document and a body, separating a non-empty body by one blank line and ending
 * it with a newline unless the options declare it verbatim.
 */
export function serializeRecordFile(document: Document, body: string, options: SerializeOptions = {}): string {
  const frontmatter = document.toString({ lineWidth: 0 });
  const ended = options.verbatim === true || body.endsWith('\n') ? body : `${body}\n`;
  const separated = body === '' ? '' : `\n${ended}`;
  return `${DELIMITER}\n${frontmatter}${DELIMITER}\n${separated}`;
}

// region | Helpers

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// endregion | Helpers
