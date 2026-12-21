import { describe, expect, it } from 'vitest';

import { buildRecordFixture } from '../../test-utils/build-record-fixture.ts';
import { parseRunRecord } from '../parse-run-record.ts';

describe(parseRunRecord, () => {
  it('reads the fields that a review uses and ignores the rest', () => {
    const fixture = buildRecordFixture();

    const result = parseRunRecord(JSON.stringify({ ...fixture, runDir: '/runs/1', spec: null, extra: [1] }));

    expect(result).toStrictEqual({ ok: true, record: fixture });
  });

  it('reads a failure and a literal-prompt run', () => {
    const fixture = buildRecordFixture({ failure: { message: 'out of memory', seed: 3, style: null }, subject: null });

    expect(parseRunRecord(JSON.stringify(fixture))).toStrictEqual({ ok: true, record: fixture });
  });

  it('reports text that is not JSON', () => {
    const result = parseRunRecord('{');

    expect(result.ok).toBe(false);
    expect(result.ok ? [] : result.problems).toStrictEqual([expect.stringMatching(/^not valid JSON: /)]);
  });

  it('refuses a document that is not an object', () => {
    expect(parseRunRecord('[]')).toStrictEqual({ ok: false, problems: ['a run record must be a JSON object'] });
  });

  it('reports every missing or mistyped field by its path', () => {
    const { createdAt: _createdAt, ...rest } = buildRecordFixture();
    const document = {
      ...rest,
      dryRun: 'no',
      failure: { message: 'boom', seed: -1 },
      images: [{ file: 'oil-1.png', prompt: 'p', seed: 1.5, style: 'oil' }, 'oil-2.png'],
    };

    expect(parseRunRecord(JSON.stringify(document))).toStrictEqual({
      ok: false,
      problems: [
        'createdAt: must be a string',
        'dryRun: must be true or false',
        'failure.seed: must be a non-negative integer',
        'failure.style: must be a string or null',
        'images[0].seed: must be a non-negative integer',
        'images[1]: must be an object',
      ],
    });
  });

  it.each(['../secret.png', 'sub/oil-1.png', String.raw`sub\oil-1.png`, '..', ''])(
    'refuses an image file of %o, which does not name a file inside the run directory',
    (file) => {
      const fixture = buildRecordFixture();
      const document = { ...fixture, images: [{ ...fixture.images[0], file }] };

      const result = parseRunRecord(JSON.stringify(document));

      expect(result.ok ? [] : result.problems).toStrictEqual([expect.stringMatching(/^images\[0\]\.file: must /)]);
    },
  );
});
