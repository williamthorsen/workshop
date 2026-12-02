import { createTempTree } from '@williamthorsen/toolbelt.testing/candidate';
import { describe, expect, it } from 'vitest';

import { markSeedChanged, readCloneRecord, readSeedMark, writeCloneRecord } from '../seed-mark.ts';

describe(readSeedMark, () => {
  it('returns the mark that markSeedChanged writes, creating the seed', () => {
    using tree = createTempTree({});
    const seedDir = tree.resolve('seed');

    markSeedChanged(seedDir, new Date('2026-12-01T00:00:00.000Z'));

    expect(readSeedMark(seedDir)).toBe('2026-12-01T00:00:00.000Z');
  });

  it('returns undefined for a seed that was never marked or whose mark is malformed', () => {
    using tree = createTempTree({ 'malformed/thor-demo-seed.json': '{"changedAt":1}', 'unmarked/': '' });

    expect(readSeedMark(tree.resolve('unmarked'))).toBeUndefined();
    expect(readSeedMark(tree.resolve('malformed'))).toBeUndefined();
  });
});

describe(readCloneRecord, () => {
  it('round-trips a mark and the absence of one', () => {
    using tree = createTempTree({ 'marked/': '', 'unmarked/': '' });

    writeCloneRecord(tree.resolve('marked'), '2026-12-01T00:00:00.000Z');
    writeCloneRecord(tree.resolve('unmarked'), undefined);

    expect(readCloneRecord(tree.resolve('marked'))).toStrictEqual({ seedChangedAt: '2026-12-01T00:00:00.000Z' });
    expect(readCloneRecord(tree.resolve('unmarked'))).toStrictEqual({ seedChangedAt: undefined });
  });

  it('returns undefined for a clone without a valid record', () => {
    using tree = createTempTree({ 'invalid/thor-demo-clone.json': '{}', 'missing/': '' });

    expect(readCloneRecord(tree.resolve('missing'))).toBeUndefined();
    expect(readCloneRecord(tree.resolve('invalid'))).toBeUndefined();
  });
});
