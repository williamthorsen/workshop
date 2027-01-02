import { describe, expect, it } from 'vitest';

import { parseBodyLinks } from '../parseBodyLinks.ts';

const ULID = '01JF8Z6Q4M9W1T3Y5B7C2D0E8G';
const STEM = `jane-doe--${ULID}`;

describe(parseBodyLinks, () => {
  it('reads the four link forms', () => {
    const body = `[[${STEM}]] [[${STEM}|Jane]] [[${STEM}#Early life]] [[${STEM}#Early life|Jane's youth]]`;

    expect(parseBodyLinks(body).map(({ target, heading, label }) => ({ target, heading, label }))).toStrictEqual([
      { target: STEM, heading: undefined, label: undefined },
      { target: STEM, heading: undefined, label: 'Jane' },
      { target: STEM, heading: 'Early life', label: undefined },
      { target: STEM, heading: 'Early life', label: "Jane's youth" },
    ]);
  });

  it('reads `\\|`, the separator escaped in a table cell, without its backslash', () => {
    const body = `| [[${STEM}\\|Jane]] | [[${STEM}#Early life\\|Jane's youth]] |`;

    expect(parseBodyLinks(body).map(({ target, heading, label }) => ({ target, heading, label }))).toStrictEqual([
      { target: STEM, heading: undefined, label: 'Jane' },
      { target: STEM, heading: 'Early life', label: "Jane's youth" },
    ]);
    expect(parseBodyLinks(body)[0]).toMatchObject({ raw: `${STEM}\\|Jane`, reference: { form: 'stem', ulid: ULID } });
  });

  it('splits at the first separator, so that a label may contain either form', () => {
    const [escaped, bare] = parseBodyLinks(`[[${STEM}\\|a|b]] [[${STEM}|a\\|b]]`);

    expect(escaped).toMatchObject({ target: STEM, label: 'a|b' });
    expect(bare).toMatchObject({ target: STEM, label: 'a\\|b' });
  });

  it('marks the links on the rows of a table, in a blockquote too, and none outside one', () => {
    const body = [
      `Before [[${STEM}]] | not a table.`,
      '',
      `Who | [[${STEM}]]`,
      ':--- | ---:',
      `[[${STEM}]] | row`,
      '',
      `After [[${STEM}]].`,
      '```',
      '| a |',
      '| - |',
      '```',
      `| [[${STEM}]] |`,
      '',
      '> [!note]',
      '> | Who |',
      '> | --- |',
      `> | [[${STEM}]] |`,
      '>',
      `> After [[${STEM}]].`,
    ].join('\n');

    expect(parseBodyLinks(body).map(({ line, isInTable }) => ({ line, isInTable }))).toStrictEqual([
      { line: 1, isInTable: false },
      { line: 3, isInTable: true },
      { line: 5, isInTable: true },
      { line: 7, isInTable: false },
      { line: 12, isInTable: false },
      { line: 17, isInTable: true },
      { line: 19, isInTable: false },
    ]);
  });

  it('reads an embed whose target is a reference, and omits one whose target is not', () => {
    const links = parseBodyLinks(`![[${STEM}]] ![[diagram.png]]`);

    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ isEmbed: true, reference: { ulid: ULID } });
  });

  it('returns a link by title without a reference, so that validation reports it', () => {
    expect(parseBodyLinks('See [[Jane Doe]].')).toStrictEqual([
      { raw: 'Jane Doe', line: 1, start: 4, end: 16, target: 'Jane Doe', isEmbed: false, isInTable: false },
    ]);
  });

  it('skips fenced code and code spans', () => {
    const body = [
      'Run `[[ -z "$x" ]]` first.',
      '```bash',
      'if [[ -z "$x" ]]; then exit; fi',
      '```',
      '~~~~',
      '[[not a link]]',
      '~~~~',
      `Then see [[${STEM}]].`,
    ].join('\n');

    const [link] = parseBodyLinks(body);

    expect(link).toMatchObject({ raw: STEM, line: 8, target: STEM, reference: { form: 'stem', slug: 'jane-doe' } });
    expect(body.slice(link?.start, link?.end)).toBe(`[[${STEM}]]`);
  });

  it('reports offsets that slice each link out of the body, an embed from its `!`', () => {
    const body = `First line.\r\nSee [[${STEM}|Jane]] and ![[${STEM}#Bio]].`;

    const slices = parseBodyLinks(body).map((link) => body.slice(link.start, link.end));

    expect(slices).toStrictEqual([`[[${STEM}|Jane]]`, `![[${STEM}#Bio]]`]);
  });
});
