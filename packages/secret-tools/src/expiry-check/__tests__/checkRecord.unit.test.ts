import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import {
  findCheckRecordPath,
  isCheckStale,
  readLastCompleted,
  STALE_AFTER_MILLISECONDS,
  writeLastCompleted,
} from '../checkRecord.ts';

const NOW = new Date('2026-12-23T09:00:00Z');

describe(writeLastCompleted, () => {
  it('records a time that readLastCompleted reads back, creating the directory', () => {
    using home = createTempTree({ '.keep': '' });
    const recordPath = findCheckRecordPath(home.dir);

    writeLastCompleted(recordPath, NOW);

    expect(readLastCompleted(recordPath)).toStrictEqual(NOW);
    expect(home.list('Library/Application Support/thor-secret')).toStrictEqual(['expiry-check.json']);
  });
});

describe(readLastCompleted, () => {
  it.each([
    ['a missing record', undefined],
    ['a record that is not JSON', 'last week'],
    ['a record without the time', '{}'],
    ['a record whose time is not a date', '{"lastCompletedAt":"yesterday"}'],
  ])('returns undefined for %s', (_label, content) => {
    using tree = createTempTree(content === undefined ? { '.keep': '' } : { 'record.json': content });

    expect(readLastCompleted(tree.resolve('record.json'))).toBeUndefined();
  });
});

describe(isCheckStale, () => {
  it('reports a check that never completed as stale', () => {
    expect(isCheckStale(undefined, NOW)).toBe(true);
  });

  it('reports a check at the limit as current, and one just past it as stale', () => {
    const atLimit = new Date(NOW.getTime() - STALE_AFTER_MILLISECONDS);

    expect(isCheckStale(atLimit, NOW)).toBe(false);
    expect(isCheckStale(new Date(atLimit.getTime() - 1), NOW)).toBe(true);
  });
});
