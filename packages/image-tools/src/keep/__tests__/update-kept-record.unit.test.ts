import { describe, expect, it } from 'vitest';

import { type KeptEntry, updateKeptRecord } from '../update-kept-record.ts';

const ENTRY: KeptEntry = {
  file: 'oil-1.png',
  keptAt: '2026-12-21T12:00:00.000Z',
  spec: '/repo/assets/hero.render.yaml',
  to: '/repo/assets/hero.png',
};

describe(updateKeptRecord, () => {
  it('starts a list when the file does not exist yet', () => {
    const result = updateKeptRecord(undefined, ENTRY);

    expect(result.ok ? JSON.parse(result.text) : undefined).toStrictEqual({ kept: [ENTRY] });
  });

  it('appends to the existing entries, keeping an earlier adoption of the same file', () => {
    const second = { ...ENTRY, keptAt: '2026-12-22T12:00:00.000Z', to: '/other/hero.png' };

    const result = updateKeptRecord(JSON.stringify({ kept: [ENTRY] }), second);

    expect(result.ok ? JSON.parse(result.text) : undefined).toStrictEqual({ kept: [ENTRY, second] });
  });

  it.each([
    ['text that is not JSON', '{', [expect.stringMatching(/^not valid JSON: /)]],
    ['a document without a kept list', '{"kept": {}}', ['kept: must be a list']],
    [
      'an entry with a missing field',
      JSON.stringify({ kept: [ENTRY, { file: 'oil-2.png' }] }),
      ['kept[1]: must be an object with string file, keptAt, spec, and to'],
    ],
  ])('refuses %s rather than replace it', (_label, text, problems) => {
    expect(updateKeptRecord(text, ENTRY)).toStrictEqual({ ok: false, problems });
  });
});
