import { decodeTime } from 'ulid';
import { describe, expect, it } from 'vitest';

import { mintId } from '../mintId.ts';
import { isUlid } from '../ulid-format.ts';

describe(mintId, () => {
  it('mints a canonical ULID for the current time', () => {
    const before = Date.now();
    const id = mintId();

    expect(isUlid(id)).toBe(true);
    expect(decodeTime(id)).toBeGreaterThanOrEqual(before);
  });

  it('encodes the given time', () => {
    const at = new Date('2024-05-01T12:00:00Z');

    expect(decodeTime(mintId(at))).toBe(at.getTime());
  });
});
