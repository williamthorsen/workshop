import { describe, expect, it } from 'vitest';

import { type ParsedRecordFile, parseRecordFile, serializeRecordFile } from '../parseRecordFile.ts';

const FILE = `---
id: 01JF8Z9K2P4R6S8T0V2X4Z6B8D
# The kind is the store's own.
kind: annual-filing
date: 2026-03-14
---

Filed online.
`;

describe(parseRecordFile, () => {
  it('reads the fields, keeping a date as a string, and the body without its separating blank line', () => {
    const parsed = parseRecordFile(FILE);

    expect(parsed).toMatchObject({
      ok: true,
      fields: { id: '01JF8Z9K2P4R6S8T0V2X4Z6B8D', kind: 'annual-filing', date: '2026-03-14' },
      body: 'Filed online.\n',
    });
  });

  it.each([
    ['without frontmatter', 'Just prose.\n'],
    ['with an unterminated block', '---\nid: x\n'],
    ['with invalid YAML', '---\nid: [x\n---\n'],
    ['with a non-mapping block', '---\n- a\n- b\n---\n'],
    ['with a horizontal rule but no opening delimiter', 'Text\n---\nmore\n---\n'],
  ])('rejects a file %s', (_case, content) => {
    expect(parseRecordFile(content).ok).toBe(false);
  });
});

describe(serializeRecordFile, () => {
  it('writes back a parsed file byte for byte', () => {
    const parsed = parseOrThrow(FILE);

    expect(serializeRecordFile(parsed.document, parsed.body)).toBe(FILE);
  });

  it('writes a file without a body', () => {
    const parsed = parseOrThrow('---\nid: x\n---\n');

    expect(serializeRecordFile(parsed.document, '')).toBe('---\nid: x\n---\n');
  });

  it('ends a body with a newline unless the body is verbatim', () => {
    const parsed = parseOrThrow('---\nid: x\n---\n');

    expect(serializeRecordFile(parsed.document, 'Text')).toBe('---\nid: x\n---\n\nText\n');
    expect(serializeRecordFile(parsed.document, 'Text', { verbatim: true })).toBe('---\nid: x\n---\n\nText');
  });

  it.each(['Text', 'Text\n', 'Text\n\n', '\nText'])('round-trips the verbatim body %j unchanged', (body) => {
    const parsed = parseOrThrow('---\nid: x\n---\n');

    expect(parseOrThrow(serializeRecordFile(parsed.document, body, { verbatim: true })).body).toBe(body);
  });
});

// region | Helpers

function parseOrThrow(content: string): ParsedRecordFile {
  const parsed = parseRecordFile(content);
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed;
}

// endregion | Helpers
