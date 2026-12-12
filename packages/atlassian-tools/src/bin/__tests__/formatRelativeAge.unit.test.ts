import { describe, expect, it } from 'vitest';

import { formatRelativeAge } from '../formatRelativeAge.ts';

const UPDATED = '2026-12-01T10:00:00.000+0000';
const THEN = Date.parse('2026-12-01T10:00:00.000Z');

describe(formatRelativeAge, () => {
  it.each([
    [0, '<1m ago'],
    [59, '<1m ago'],
    [60, '~1m ago'],
    [3599, '~59m ago'],
    [3600, '~1h ago'],
    [86_399, '~23h ago'],
    [86_400, '~1d ago'],
    [29 * 86_400, '~29d ago'],
    [30 * 86_400, '~1mo ago'],
    [364 * 86_400, '~12mo ago'],
    [365 * 86_400, '~1y ago'],
    [3 * 365 * 86_400, '~3y ago'],
  ])('formats an age of %ds as %j', (seconds, expected) => {
    expect(formatRelativeAge(UPDATED, THEN + seconds * 1000)).toBe(expected);
  });

  it('reads the offset that Jira writes', () => {
    expect(formatRelativeAge('2026-12-01T10:00:00.000+0200', THEN)).toBe('~2h ago');
  });

  it('reads a timestamp after now as under a minute', () => {
    expect(formatRelativeAge(UPDATED, THEN - 5000)).toBe('<1m ago');
  });

  it('returns undefined for a timestamp that does not parse', () => {
    expect(formatRelativeAge('yesterday', THEN)).toBeUndefined();
  });
});
