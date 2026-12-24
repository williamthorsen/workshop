import { describe, expect, it } from 'vitest';

import { addPendingRevocation, parsePendingRevocation } from '../pendingRevocation.ts';

describe(addPendingRevocation, () => {
  it('appends an entry to the recorded ones', () => {
    expect(addPendingRevocation('tok_1', 'tok_2')).toBe('tok_1,tok_2');
  });

  it('moves an entry that is already recorded to the end rather than repeat it', () => {
    expect(addPendingRevocation('tok_1, tok_2', 'tok_1')).toBe('tok_2,tok_1');
  });

  it('starts the list when nothing is recorded', () => {
    expect(addPendingRevocation(undefined, 'tok_1')).toBe('tok_1');
  });
});

describe(parsePendingRevocation, () => {
  it('splits the entries, trimming them and dropping empty ones', () => {
    expect(parsePendingRevocation(' tok_1 ,, tok_2,')).toStrictEqual(['tok_1', 'tok_2']);
  });

  it('returns nothing for an absent or empty field', () => {
    expect(parsePendingRevocation(undefined)).toStrictEqual([]);
    expect(parsePendingRevocation('')).toStrictEqual([]);
  });
});
