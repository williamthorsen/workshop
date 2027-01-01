import { describe, expect, it } from 'vitest';

import { ExamplesFileError, parseExamplesText, serializeExamples } from '../examples-file.ts';

const FIRST = { id: 'mail/t1/m1', state: 'one', label: false };
const SECOND = { id: 'mail/t2/m2', state: 'two', label: true };

describe(parseExamplesText, () => {
  it('reads the examples by id in file order, skipping blank lines', () => {
    const text = `${JSON.stringify(FIRST)}\n\n${JSON.stringify(SECOND)}\n`;

    expect(parseExamplesText(text).values().toArray()).toStrictEqual([FIRST, SECOND]);
  });

  it('keeps only the id, the state, and the label of a line', () => {
    const examples = parseExamplesText(`${JSON.stringify({ ...FIRST, probability: 0.2 })}\n`);

    expect(examples.get(FIRST.id)).toStrictEqual(FIRST);
  });

  it.each([
    ['not JSON', '{', 'line 1 is not JSON'],
    ['not an object', '[1]', 'line 1 is not an object with a string id'],
    [
      'without a label',
      JSON.stringify({ id: 'a', state: 's' }),
      'line 1 does not have a string state and a boolean label',
    ],
    ['a repeated id', `${JSON.stringify(FIRST)}\n${JSON.stringify(FIRST)}`, `line 2 repeats the id ${FIRST.id}`],
  ])('rejects a line that is %s', (_case, text, message) => {
    expect(() => parseExamplesText(text)).toThrow(ExamplesFileError);
    expect(() => parseExamplesText(text)).toThrow(message);
  });
});

describe(serializeExamples, () => {
  it('round-trips, replacing an id in place and appending a new one', () => {
    const examples = parseExamplesText(serializeExamples(new Map([[FIRST.id, FIRST]])));
    const replaced = { ...FIRST, label: true };
    examples.set(SECOND.id, SECOND);
    examples.set(FIRST.id, replaced);

    const text = serializeExamples(examples);

    expect(text).toBe(`${JSON.stringify(replaced)}\n${JSON.stringify(SECOND)}\n`);
    expect(parseExamplesText(text).values().toArray()).toStrictEqual([replaced, SECOND]);
  });
});
