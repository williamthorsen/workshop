import { describe, expect, it } from 'vitest';

import { readExamples } from '../read-examples.ts';

describe(readExamples, () => {
  it('reads each non-blank line as an example', () => {
    const text = [
      '{"id": "g1", "state": "Invoice 2291.", "label": true}',
      '',
      '{"id": "g2", "state": "Newsletter.", "label": false}',
      '',
    ].join('\n');

    expect(readExamples(text)).toStrictEqual({
      ok: true,
      examples: [
        { id: 'g1', state: 'Invoice 2291.', label: true },
        { id: 'g2', state: 'Newsletter.', label: false },
      ],
    });
  });

  it.each([
    ['a line that is not JSON', '{"id": "g1"', /^line 1: is not JSON$/],
    ['a line that is not an object', '["g1"]', /^line 1: must be an object/],
    ['an unknown key', '{"id": "g1", "state": "s", "label": true, "score": 1}', /^line 1: unknown key "score"/],
    ['an empty id', '{"id": "", "state": "s", "label": true}', /^line 1: id must be a non-empty string$/],
    ['a state that is not a string', '{"id": "g1", "state": 3, "label": true}', /^line 1: state must be a string$/],
    ['a label that is not a boolean', '{"id": "g1", "state": "s", "label": "yes"}', /^line 1: label must be true/],
  ])('rejects %s', (_name, text, message) => {
    expect(readExamples(text)).toMatchObject({ ok: false, message: expect.stringMatching(message) });
  });

  it('rejects a duplicate id, naming both lines', () => {
    const text = [
      '{"id": "g1", "state": "a", "label": true}',
      '{"id": "g2", "state": "b", "label": false}',
      '{"id": "g1", "state": "c", "label": false}',
    ].join('\n');

    expect(readExamples(text)).toStrictEqual({ ok: false, message: 'line 3: id "g1" also appears on line 1' });
  });

  it('rejects a file without a positive example', () => {
    const result = readExamples('{"id": "g1", "state": "a", "label": false}\n');

    expect(result).toMatchObject({
      ok: false,
      message: expect.stringMatching(/does not contain an example whose label is true/),
    });
  });

  it('rejects a file without a negative example', () => {
    const result = readExamples('{"id": "g1", "state": "a", "label": true}\n');

    expect(result).toMatchObject({
      ok: false,
      message: expect.stringMatching(/does not contain an example whose label is false/),
    });
  });
});
