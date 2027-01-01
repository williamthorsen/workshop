import { describe, expect, it } from 'vitest';

import { readQuestion } from '../read-question.ts';

describe(readQuestion, () => {
  it('reads a yes-no question from YAML', () => {
    const result = readQuestion('type: yes-no\ninstructions: Should the judge read this?\n');

    expect(result).toStrictEqual({
      ok: true,
      question: { type: 'yes-no', instructions: 'Should the judge read this?' },
    });
  });

  it('reads a yes-no question from JSON', () => {
    const result = readQuestion('{"type": "yes-no", "instructions": "Act?"}');

    expect(result).toStrictEqual({ ok: true, question: { type: 'yes-no', instructions: 'Act?' } });
  });

  it.each([
    ['text that does not parse', 'type: [yes-no', /cannot be read as YAML or JSON/],
    ['a value that is not a mapping', '- yes-no', /must be a mapping/],
    ['an unknown key', 'type: yes-no\ninstructions: Act?\nthreshold: 0.05\n', /unknown key "threshold"/],
    ['another question type', 'type: choice\ninstructions: Which?\n', /type must be yes-no, not "choice"/],
    ['missing instructions', 'type: yes-no\n', /instructions must be a non-empty string/],
  ])('rejects %s', (_name, text, message) => {
    const result = readQuestion(text);

    expect(result).toMatchObject({ ok: false, message: expect.stringMatching(message) });
  });
});
