import { describe, expect, it } from 'vitest';

import { formatReference, parseReference } from '../parseReference.ts';

const ULID = '01JF8Z6Q4M9W1T3Y5B7C2D0E8G';

describe(parseReference, () => {
  it('reads a slug and a ULID', () => {
    expect(parseReference(`jane-doe--${ULID}`)).toStrictEqual({ form: 'stem', slug: 'jane-doe', ulid: ULID });
  });

  it('reads a bare ULID', () => {
    expect(parseReference(ULID)).toStrictEqual({ form: 'stem', ulid: ULID });
  });

  it('reads a bare slug', () => {
    expect(parseReference('jane-doe')).toStrictEqual({ form: 'bare-slug', slug: 'jane-doe' });
  });

  it.each(['Jane Doe', `Jane--${ULID}`, `jane-doe--${ULID.toLowerCase()}`, 'jane--doe', `jane-doe--${ULID}x`])(
    'rejects %j',
    (value) => {
      expect(parseReference(value)).toBeUndefined();
    },
  );
});

describe(formatReference, () => {
  it('formats a stem with and without a slug', () => {
    expect(formatReference(ULID, 'jane-doe')).toBe(`jane-doe--${ULID}`);
    expect(formatReference(ULID)).toBe(ULID);
  });
});
