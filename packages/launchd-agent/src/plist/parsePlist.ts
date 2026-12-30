/** A value of an XML property list, limited to the types that an agent's plist uses. */
export type PlistValue = string | number | boolean | readonly PlistValue[] | PlistDict;

/** A plist dictionary, whose keys keep the order in which the plist lists them. */
export interface PlistDict {
  readonly [key: string]: PlistValue;
}

/** Where the parser is in the document. */
interface Cursor {
  index: number;
  readonly text: string;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', apos: "'", gt: '>', lt: '<', quot: '"' };

/**
 * Parses an XML property list made of `dict`, `array`, `key`, `string`, `integer`, `true`, and `false` elements,
 * ignoring the whitespace and comments between them. Throws on a binary plist, on any other element, and on markup that
 * is not well formed, with a message that names what it found but not the file.
 */
export function parsePlist(xml: string): PlistValue {
  if (xml.startsWith('bplist')) {
    throw new Error('The plist is binary; only XML plists can be read.');
  }

  const cursor: Cursor = { index: 0, text: xml };
  skipMarkup(cursor, /<\?xml\s[^>]*?\?>/y);
  skipMarkup(cursor, /<!DOCTYPE\s[^>]*>/y);
  skipIgnorable(cursor);
  if (!consume(cursor, /<plist(?:\s[^>]*)?>/y)) {
    throw new Error(`Expected <plist> ${describePosition(cursor)}.`);
  }

  const value = parseValue(cursor);
  skipIgnorable(cursor);
  if (!consume(cursor, /<\/plist>/y)) {
    throw new Error(`Expected </plist> ${describePosition(cursor)}.`);
  }

  skipIgnorable(cursor);
  if (cursor.index < xml.length) {
    throw new Error(`Unexpected content after </plist> ${describePosition(cursor)}.`);
  }

  return value;
}

// region | Helpers

/** Advances past the pattern when it matches at the cursor, and returns the match. */
function consume(cursor: Cursor, pattern: RegExp): RegExpExecArray | undefined {
  pattern.lastIndex = cursor.index;
  const match = pattern.exec(cursor.text);
  if (match === null) return undefined;

  cursor.index = pattern.lastIndex;
  return match;
}

/** Decodes the predefined XML entities and numeric character references, and throws on a bare `&`. */
function decodeEntities(text: string): string {
  return text.replaceAll(
    /&(?:#x([\da-f]+)|#(\d+)|([a-z]+));|&/gi,
    (match: string, hex?: string, decimal?: string, name?: string) => {
      if (hex !== undefined) return String.fromCodePoint(Number.parseInt(hex, 16));
      if (decimal !== undefined) return String.fromCodePoint(Number.parseInt(decimal, 10));

      const character = name === undefined ? undefined : ENTITIES[name];
      if (character === undefined) throw new Error(`Unknown entity "${match}".`);
      return character;
    },
  );
}

/** Describes the cursor's offset and the text that starts there, for an error message. */
function describePosition(cursor: Cursor): string {
  const excerpt = cursor.text.slice(cursor.index, cursor.index + 20);
  return excerpt === '' ? 'at the end of the plist' : `at offset ${cursor.index}, found "${excerpt}"`;
}

/** Parses the items of an `array` whose opening tag the cursor has passed. */
function parseArray(cursor: Cursor): PlistValue[] {
  const items: PlistValue[] = [];

  for (;;) {
    skipIgnorable(cursor);
    if (consume(cursor, /<\/array>/y)) return items;
    items.push(parseValue(cursor));
  }
}

/** Parses the entries of a `dict` whose opening tag the cursor has passed. */
function parseDict(cursor: Cursor): PlistDict {
  // A map keeps a `__proto__` key an ordinary entry, which assignment to an object would not.
  const entries = new Map<string, PlistValue>();

  for (;;) {
    skipIgnorable(cursor);
    if (consume(cursor, /<\/dict>/y)) return Object.fromEntries(entries);
    if (!consume(cursor, /<key>/y)) {
      throw new Error(`Expected <key> or </dict> ${describePosition(cursor)}.`);
    }

    const key = readText(cursor, 'key');
    if (entries.has(key)) throw new Error(`The dictionary repeats the key "${key}".`);

    skipIgnorable(cursor);
    if (cursor.text.startsWith('</dict>', cursor.index)) throw new Error(`The key "${key}" does not have a value.`);
    entries.set(key, parseValue(cursor));
  }
}

/** Parses the text of an `integer` element, which must be a safe integer. */
function parseInteger(text: string): number {
  const value = /^\s*-?\d+\s*$/.test(text) ? Number(text) : NaN;
  if (!Number.isSafeInteger(value)) {
    throw new TypeError(`"${text}" is not an integer.`);
  }
  return value;
}

/** Parses the element at the cursor. */
function parseValue(cursor: Cursor): PlistValue {
  skipIgnorable(cursor);
  const tag = consume(cursor, /<([a-z]+)\s*(\/?)>/iy);
  if (tag === undefined) throw new Error(`Expected an element ${describePosition(cursor)}.`);

  const [, name, selfClosing] = tag;
  const isEmpty = selfClosing === '/';

  switch (name) {
    case 'array':
      return isEmpty ? [] : parseArray(cursor);
    case 'dict':
      return isEmpty ? {} : parseDict(cursor);
    case 'false':
    case 'true':
      if (!isEmpty && !consume(cursor, new RegExp(String.raw`\s*</${name}>`, 'y'))) {
        throw new Error(`Expected </${name}> ${describePosition(cursor)}.`);
      }
      return name === 'true';
    case 'integer':
      return parseInteger(isEmpty ? '' : readText(cursor, 'integer'));
    case 'string':
      return isEmpty ? '' : readText(cursor, 'string');
    default:
      throw new Error(`Unsupported element <${name}>.`);
  }
}

/** Reads and decodes the text up to the element's closing tag, which must not contain markup. */
function readText(cursor: Cursor, name: string): string {
  const closingTag = `</${name}>`;
  const end = cursor.text.indexOf(closingTag, cursor.index);
  if (end === -1) throw new Error(`<${name}> is not closed.`);

  const text = cursor.text.slice(cursor.index, end);
  if (text.includes('<')) throw new Error(`<${name}> contains markup, which is not supported.`);

  cursor.index = end + closingTag.length;
  return decodeEntities(text);
}

/** Skips whitespace and comments. */
function skipIgnorable(cursor: Cursor): void {
  let hasAdvanced = true;
  while (hasAdvanced) {
    hasAdvanced = consume(cursor, /\s+/y) !== undefined || consume(cursor, /<!--[\s\S]*?-->/y) !== undefined;
  }
}

/** Skips the ignorable content and then the markup, when the markup comes next. */
function skipMarkup(cursor: Cursor, pattern: RegExp): void {
  skipIgnorable(cursor);
  consume(cursor, pattern);
}

// endregion | Helpers
